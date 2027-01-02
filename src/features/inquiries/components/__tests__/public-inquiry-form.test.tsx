import { screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/submit-inquiry-command",
  async () =>
    (await import("./inquiries-ui-fixture")).commandFiles.submitInquiry,
);

import {
  ADDRESS,
  button,
  commands,
  pasteInto,
  prepareBrowser,
  resetInquiriesUi,
  textbox,
} from "./inquiries-ui-fixture";
import {
  consent,
  CONSENT_PROBLEM,
  fill,
  openForm,
  send,
  sentInputs,
  THANKS,
} from "./public-form-fixture";

const EMAIL_PROBLEM = "Type a correct email";
const MESSAGE_PROBLEM = "Type a message of at most 5000 characters";
const TRAP = "Leave this field empty";

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("what the public form asks about", () => {
  it("shows the title, the company and the text above the form", () => {
    openForm();

    expect(
      screen.getByRole("heading", { name: "Ask for an offer" }),
    ).toBeVisible();
    expect(screen.getByText(/Acme/)).toBeVisible();
    expect(screen.getByText("Tell us what you need")).toBeVisible();
  });

  it("shows HTML in the texts of the company as text", () => {
    openForm({
      introduction: "<b>Hello</b>",
      consentText: "<script>1</script>",
    });

    expect(screen.getByText("<b>Hello</b>")).toBeVisible();
    expect(screen.getByText("<script>1</script>")).toBeVisible();
    expect(document.body.querySelector("b, script")).toBeNull();
  });

  it("asks only for the email and the message when the rest is off", () => {
    openForm({
      nameField: "off",
      phoneField: "off",
      companyField: "off",
      introduction: null,
      consentText: null,
    });

    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(textbox(/^Email/)).toBeRequired();
    expect(textbox(/^Message/)).toBeRequired();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it.each([
    ["nameField", /^Name/, /^Phone/, /^Company/],
    ["phoneField", /^Phone/, /^Name/, /^Company/],
    ["companyField", /^Company/, /^Name/, /^Phone/],
  ] as const)(
    "marks only the one with %s as required",
    (setting, required, optional, another) => {
      openForm({ [setting]: "required" });

      expect(textbox(required)).toBeRequired();
      expect(textbox(optional)).not.toBeRequired();
      expect(textbox(another)).not.toBeRequired();
    },
  );

  it.each([
    ["nameField", /^Name/],
    ["phoneField", /^Phone/],
    ["companyField", /^Company/],
  ] as const)("leaves out only the one with %s off", (setting, field) => {
    openForm({ [setting]: "off" });

    expect(screen.queryByRole("textbox", { name: field })).toBeNull();
    expect(screen.getAllByRole("textbox")).toHaveLength(4);
  });

  it("leaves no empty paragraph when there is no text above the form", () => {
    openForm({ introduction: null, consentText: null });

    expect(
      screen.getAllByRole("paragraph").map(({ textContent }) => textContent),
    ).toEqual(["Acme"]);
  });

  it("opens the keyboard with digits only for the phone", () => {
    openForm();

    expect(textbox(/^Phone/)).toHaveAttribute("type", "tel");
    expect(textbox(/^Name/)).toHaveAttribute("type", "text");
    expect(textbox(/^Company/)).toHaveAttribute("type", "text");
  });

  it("lets the browser fill in the data of the person", () => {
    openForm();

    expect(textbox(/^Name/)).toHaveAttribute("autocomplete", "name");
    expect(textbox(/^Phone/)).toHaveAttribute("autocomplete", "tel");
    expect(textbox(/^Company/)).toHaveAttribute("autocomplete", "organization");
    expect(textbox(/^Email/)).toHaveAttribute("autocomplete", "email");
  });

  it("shows the consent without a tick", () => {
    openForm();

    expect(consent()).toHaveAccessibleName(/^I agree to everything/);
    expect(consent()).not.toBeChecked();
    expect(consent()).toBeRequired();
  });
});

describe("the field for robots", () => {
  it("is not there for a screen reader and is not filled in by the browser", () => {
    openForm();
    const trap = screen.getByLabelText(TRAP);

    expect(trap).toHaveValue("");
    expect(trap).toHaveAttribute("autocomplete", "off");
    expect(screen.getAllByRole("textbox")).not.toContain(trap);
    expect(screen.getAllByRole("textbox")).toHaveLength(5);
  });

  it("is skipped by the Tab key on the way to the button", async () => {
    const user = openForm();
    const trap = screen.getByLabelText(TRAP);
    const visited: (Element | null)[] = [];

    for (let step = 0; step < 10; step += 1) {
      await user.tab();
      visited.push(document.activeElement);
    }

    expect(visited).toContain(button("Send the inquiry"));
    expect(visited).toContain(textbox(/^Message/));
    expect(visited).not.toContain(trap);
  });
});

describe("wrong answers in the public form", () => {
  it("are shown next to each field, and nothing is sent", async () => {
    const user = openForm({ phoneField: "required" });

    await send(user);

    expect(textbox(/^Email/)).toHaveAccessibleDescription(EMAIL_PROBLEM);
    expect(textbox(/^Message/)).toHaveAccessibleDescription(MESSAGE_PROBLEM);
    expect(textbox(/^Phone/)).toHaveAccessibleDescription(
      "Type a phone of at most 50 characters",
    );
    expect(consent()).toHaveAccessibleDescription(CONSENT_PROBLEM);
    for (const field of [
      textbox(/^Email/),
      textbox(/^Message/),
      textbox(/^Phone/),
      consent(),
    ]) {
      expect(field).toBeInvalid();
    }
    expect(textbox(/^Name/)).toBeValid();
    expect(textbox(/^Company/)).toBeValid();
    expect(commands.submitInquiry).not.toHaveBeenCalled();
    expect(screen.queryByText(THANKS)).toBeNull();
  });

  it.each([
    ["without @", "abc"],
    ["without a domain", "anna@"],
    ["of 255 characters", `${"a".repeat(249)}@ab.pl`],
  ])("include an email %s, which stays in the field", async (_name, email) => {
    const user = openForm();
    await fill(user);
    await user.click(consent());
    await pasteInto(user, textbox(/^Email/), email);

    await send(user);

    expect(textbox(/^Email/)).toHaveAccessibleDescription(EMAIL_PROBLEM);
    expect(textbox(/^Email/)).toHaveValue(email);
    expect(textbox(/^Message/)).toBeValid();
    expect(screen.queryByText(CONSENT_PROBLEM)).toBeNull();
    expect(commands.submitInquiry).not.toHaveBeenCalled();
  });

  it.each([
    [/^Name/, 201, "Type a name of at most 200 characters"],
    [/^Phone/, 51, "Type a phone of at most 50 characters"],
    [/^Company/, 201, "Type a company of at most 200 characters"],
    [/^Message/, 5001, MESSAGE_PROBLEM],
  ])(
    "include the text in %s with %i characters",
    async (field, length, text) => {
      const user = openForm();
      await fill(user);
      await user.click(consent());
      await pasteInto(user, textbox(field), "1".repeat(length));

      await send(user);

      expect(textbox(field)).toHaveAccessibleDescription(text);
      expect(textbox(field)).toBeInvalid();
      expect(textbox(/^Email/)).toBeValid();
      expect(commands.submitInquiry).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["nameField", /^Name/],
    ["phoneField", /^Phone/],
    ["companyField", /^Company/],
  ] as const)(
    "include spaces in a field that is required by %s",
    async (setting, field) => {
      const user = openForm({ [setting]: "required" });
      await fill(user);
      await user.click(consent());
      await user.type(textbox(field), "  ");

      await send(user);

      expect(textbox(field)).toBeInvalid();
      expect(commands.submitInquiry).not.toHaveBeenCalled();
    },
  );

  it("include only the consent when the rest is right, and go away after the tick", async () => {
    const user = openForm();
    await fill(user);

    await send(user);

    expect(screen.getByText(CONSENT_PROBLEM)).toBeVisible();
    expect(textbox(/^Email/)).toBeValid();
    expect(commands.submitInquiry).not.toHaveBeenCalled();

    await user.click(consent());
    await send(user);
    await waitFor(() => expect(commands.submitInquiry).toHaveBeenCalledOnce());
    expect(screen.queryByText(CONSENT_PROBLEM)).toBeNull();
  });

  it("do not include the longest texts that are allowed", async () => {
    const user = openForm();
    await pasteInto(user, textbox(/^Email/), "anna@example.com");
    await pasteInto(user, textbox(/^Name/), "n".repeat(200));
    await pasteInto(user, textbox(/^Phone/), "1".repeat(50));
    await pasteInto(user, textbox(/^Company/), "c".repeat(200));
    await pasteInto(user, textbox(/^Message/), "m".repeat(5000));
    await user.click(consent());

    await send(user);

    await waitFor(() => expect(commands.submitInquiry).toHaveBeenCalledOnce());
    expect(commands.submitInquiry.mock.calls[0]?.[0]).toBe(ADDRESS);
    expect(sentInputs()).toMatchObject([
      {
        name: "n".repeat(200),
        phone: "1".repeat(50),
        company: "c".repeat(200),
        message: "m".repeat(5000),
      },
    ]);
  });
});
