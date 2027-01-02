import { act, screen, waitFor } from "@testing-library/react";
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

import type { PublicForm } from "../../contracts/form.types";
import {
  CHANGED,
  commands,
  NEW_VERSION,
  page,
  prepareBrowser,
  PUBLIC_FORM,
  refresh,
  resetInquiriesUi,
  textbox,
  type User,
} from "./inquiries-ui-fixture";
import {
  consent,
  CONSENT_PROBLEM,
  fill,
  fillAndSend,
  openForm,
  send,
  sentInputs,
  server,
  THANKS,
} from "./public-form-fixture";

const CHANGED_NOTE = "This form has just changed. Check it and send it again";
const REOPENED_AT = 1772359500000;

function changeOnServer(changes: Partial<PublicForm>): void {
  server.form = {
    ...PUBLIC_FORM,
    version: NEW_VERSION,
    openedAt: REOPENED_AT,
    ...changes,
  };
}

async function sentToChangedForm(changes: Partial<PublicForm>): Promise<User> {
  commands.submitInquiry.mockResolvedValueOnce(CHANGED);
  const user = openForm();
  await user.type(textbox(/^Phone/), "123 456");
  changeOnServer(changes);
  await fillAndSend(user);
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  return user;
}

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("a form that changed while somebody was filling it in", () => {
  it("says so, shows the new text and keeps what was typed without the tick", async () => {
    await sentToChangedForm({ consentText: "I agree to less" });

    expect(await screen.findByRole("alert")).toHaveTextContent(CHANGED_NOTE);
    await waitFor(() =>
      expect(consent()).toHaveAccessibleName(/^I agree to less/),
    );
    expect(screen.queryByText("I agree to everything")).toBeNull();
    expect(consent()).not.toBeChecked();
    expect(textbox(/^Email/)).toHaveValue("anna@example.com");
    expect(textbox(/^Phone/)).toHaveValue("123 456");
    expect(textbox(/^Message/)).toHaveValue("Ten desks");
    expect(screen.queryByText(THANKS)).toBeNull();
    expect(commands.submitInquiry).toHaveBeenCalledOnce();
  });

  it("is not sent until the new text is ticked, and then goes with the new version and the first time of opening", async () => {
    const user = await sentToChangedForm({ consentText: "I agree to less" });
    await waitFor(() => expect(consent()).not.toBeChecked());

    await send(user);
    expect(screen.getByText(CONSENT_PROBLEM)).toBeVisible();
    expect(commands.submitInquiry).toHaveBeenCalledOnce();

    await user.click(consent());
    await send(user);

    await screen.findByText(THANKS);
    expect(sentInputs()).toMatchObject([
      {
        version: "2027-03-01T10:00:00.123Z",
        openedAt: 1772359200000,
        hasConsent: true,
      },
      {
        version: "2027-03-01T10:05:00.000Z",
        openedAt: 1772359200000,
        email: "anna@example.com",
        phone: "123 456",
        message: "Ten desks",
        hasConsent: true,
      },
    ]);
  });

  it("keeps the tick when only other texts changed", async () => {
    const user = await sentToChangedForm({ title: "Ask for a quote" });

    expect(
      await screen.findByRole("heading", { name: "Ask for a quote" }),
    ).toBeVisible();
    expect(consent()).toBeChecked();

    await send(user);
    await screen.findByText(THANKS);
    expect(sentInputs()[1]).toMatchObject({
      version: "2027-03-01T10:05:00.000Z",
      hasConsent: true,
    });
  });

  it("does not send a phone that the form no longer asks about", async () => {
    const user = await sentToChangedForm({ phoneField: "off" });
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: /^Phone/ })).toBeNull(),
    );

    await send(user);

    await screen.findByText(THANKS);
    expect(["", null]).toContain(sentInputs()[1]?.phone);
  });

  it("does not send a tick for a consent that is gone", async () => {
    const user = await sentToChangedForm({ consentText: null });
    await waitFor(() => expect(screen.queryByRole("checkbox")).toBeNull());

    await send(user);

    await screen.findByText(THANKS);
    expect(sentInputs()[1]).toMatchObject({ hasConsent: false });
  });

  it("asks for a name that is required now", async () => {
    const user = await sentToChangedForm({ nameField: "required" });
    await waitFor(() => expect(textbox(/^Name/)).toBeRequired());

    await send(user);

    expect(textbox(/^Name/)).toBeInvalid();
    expect(commands.submitInquiry).toHaveBeenCalledOnce();
  });
});

it("a refresh that nobody asked for keeps what was typed and ticks no new text", async () => {
  const user = openForm();
  await fill(user);
  await user.click(consent());

  changeOnServer({ consentText: "I agree to less" });
  act(() => page.refresh());

  expect(textbox(/^Email/)).toHaveValue("anna@example.com");
  expect(textbox(/^Message/)).toHaveValue("Ten desks");
  expect(
    screen.queryByRole("checkbox", { name: /^I agree to less/, checked: true }),
  ).toBeNull();
});
