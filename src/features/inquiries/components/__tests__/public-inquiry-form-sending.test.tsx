import { fireEvent, screen, waitFor } from "@testing-library/react";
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
  answerLater,
  button,
  commands,
  prepareBrowser,
  refresh,
  resetInquiriesUi,
  textbox,
} from "./inquiries-ui-fixture";
import {
  consent,
  fill,
  fillAndSend,
  openForm,
  SEND,
  send,
  sentInputs,
  THANKS,
} from "./public-form-fixture";

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("an inquiry that is sent", () => {
  it("has everything that was typed, the version and the time of opening", async () => {
    const user = openForm();
    await fill(user);
    await user.type(textbox(/^Name/), "Anna Nowak");
    await user.type(textbox(/^Phone/), "123 456");
    await user.type(textbox(/^Company/), "Northwind");
    await user.click(consent());

    await send(user);

    await screen.findByText(THANKS);
    expect(commands.submitInquiry.mock.calls).toEqual([
      [
        "AZCgAAAAcACAAAAAAAAACgAAECAwQFBgcICQoLDA0ODw",
        {
          version: "2027-03-01T10:00:00.123Z",
          openedAt: 1772359200000,
          trap: "",
          email: "anna@example.com",
          name: "Anna Nowak",
          phone: "123 456",
          company: "Northwind",
          message: "Ten desks",
          hasConsent: true,
        },
      ],
    ]);
  });

  it("needs no name, phone, company or consent when the form does not", async () => {
    const user = openForm({
      nameField: "optional",
      phoneField: "off",
      companyField: "off",
      consentText: null,
    });
    await fill(user);

    await send(user);

    await screen.findByText(THANKS);
    const [input] = sentInputs();
    expect(["", null]).toContain(input?.name);
    expect(["", null]).toContain(input?.phone);
    expect(["", null]).toContain(input?.company);
    expect(input).toMatchObject({ hasConsent: false });
  });

  it.each([
    ["en", SEND, THANKS],
    ["pl", "Wyślij zapytanie", "Dziękujemy. Zapytanie zostało wysłane"],
  ] as const)(
    "is confirmed in %s by a heading that gets the focus, in place of the form",
    async (locale, label, thanks) => {
      const user = openForm({ locale }, { locale });
      await user.type(textbox(/^E-?mail/), "anna@example.com");
      await user.type(textbox(/^(Message|Wiadomość)/), "Ten desks");
      await user.click(consent());

      await user.click(button(label));

      const heading = await screen.findByRole("heading", { name: thanks });
      await waitFor(() => expect(heading).toHaveFocus());
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("is not confirmed before the answer comes", async () => {
    const answer = answerLater(commands.submitInquiry);
    const user = openForm();

    await fillAndSend(user);

    expect(screen.queryByText(THANKS)).toBeNull();
    await answer({ success: true });
    expect(await screen.findByText(THANKS)).toBeVisible();
  });

  it("is sent once after a double click and the Enter key", async () => {
    const answer = answerLater(commands.submitInquiry);
    const user = openForm();
    await fill(user);
    await user.click(consent());

    await user.dblClick(button(SEND));
    await user.click(button(SEND));
    await user.type(textbox(/^Email/), "{Enter}");

    expect(commands.submitInquiry).toHaveBeenCalledOnce();
    await answer({ success: true });
    await screen.findByText(THANKS);
    expect(commands.submitInquiry).toHaveBeenCalledOnce();
  });

  it("is sent by the Enter key in a field", async () => {
    const user = openForm();
    await fill(user);
    await user.click(consent());

    await user.type(textbox(/^Email/), "{Enter}");

    await screen.findByText(THANKS);
    expect(commands.submitInquiry).toHaveBeenCalledOnce();
  });

  it("carries the text of a robot and gives it the same answer", async () => {
    const user = openForm();
    fireEvent.change(screen.getByLabelText("Leave this field empty"), {
      target: { value: "https://spam.example" },
    });

    await fillAndSend(user);

    expect(await screen.findByRole("heading", { name: THANKS })).toBeVisible();
    expect(sentInputs()).toMatchObject([{ trap: "https://spam.example" }]);
  });
});

describe("an inquiry that is not sent", () => {
  it.each([
    ["inquiries.too-many", "Too many inquiries. Try again later"],
    ["inquiries.form-closed", "This form is closed"],
    ["core.invalid-input", "Check what you typed and send it again"],
    ["inquiries.save-failed", "Could not save"],
    ["something.else", "Could not save"],
  ])(
    "says why after %s in the language of the form, and keeps what was typed",
    async (code, text) => {
      commands.submitInquiry.mockResolvedValueOnce({
        success: false,
        code,
        error: "Tekst w innym języku",
      });
      const user = openForm();

      await fillAndSend(user);

      expect(await screen.findByRole("alert")).toHaveTextContent(text);
      expect(screen.queryByText(/Tekst w innym języku/)).toBeNull();
      expect(textbox(/^Email/)).toHaveValue("anna@example.com");
      expect(textbox(/^Message/)).toHaveValue("Ten desks");
      expect(consent()).toBeChecked();
      expect(screen.queryByText(THANKS)).toBeNull();
    },
  );

  it("can be sent again after a lost connection", async () => {
    commands.submitInquiry.mockRejectedValueOnce(new Error("offline"));
    const user = openForm();
    await fillAndSend(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save",
    );
    expect(textbox(/^Message/)).toHaveValue("Ten desks");
    expect(refresh).not.toHaveBeenCalled();

    await send(user);

    await screen.findByText(THANKS);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(commands.submitInquiry).toHaveBeenCalledTimes(2);
  });
});
