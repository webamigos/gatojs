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
  formOf,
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
  THANKS,
} from "./public-form-fixture";

const TOO_MANY = {
  success: false,
  code: "inquiries.too-many",
  error: "Too many inquiries. Try again later",
};

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the message of an earlier refusal", () => {
  it("goes away as soon as the inquiry is sent again", async () => {
    commands.submitInquiry.mockResolvedValueOnce(TOO_MANY);
    const user = openForm();
    await fillAndSend(user);
    await screen.findByRole("alert");
    const answer = answerLater(commands.submitInquiry);

    await send(user);

    expect(commands.submitInquiry).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    await answer({ success: true });
    await screen.findByText(THANKS);
  });

  it("goes away when the next attempt has a wrong field", async () => {
    commands.submitInquiry.mockResolvedValueOnce(TOO_MANY);
    const user = openForm();
    await fillAndSend(user);
    await screen.findByRole("alert");
    await user.clear(textbox(/^Message/));

    await send(user);

    expect(textbox(/^Message/)).toBeInvalid();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(commands.submitInquiry).toHaveBeenCalledOnce();
  });
});

describe("a refusal for another reason than a changed form", () => {
  it.each([
    ["inquiries.too-many", "Too many inquiries. Try again later"],
    ["inquiries.form-closed", "This form is closed"],
    ["core.invalid-input", "Check what you typed and send it again"],
    ["inquiries.save-failed", "Could not save"],
  ])("does not load the page again after %s", async (code, text) => {
    commands.submitInquiry.mockResolvedValueOnce({
      success: false,
      code,
      error: text,
    });
    const user = openForm();

    await fillAndSend(user);

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("the submit event of the public form", () => {
  it("does not make the browser leave the page", () => {
    openForm();

    expect(fireEvent.submit(formOf(button(SEND)))).toBe(false);
  });

  it("sends nothing while an inquiry is on its way, also without the button", async () => {
    const answer = answerLater(commands.submitInquiry);
    const user = openForm();
    await fill(user);
    await user.click(consent());
    const form = formOf(button(SEND));

    fireEvent.submit(form);
    await waitFor(() => expect(commands.submitInquiry).toHaveBeenCalledOnce());
    fireEvent.submit(form);

    await answer({ success: true });
    await screen.findByText(THANKS);
    expect(commands.submitInquiry).toHaveBeenCalledOnce();
  });
});
