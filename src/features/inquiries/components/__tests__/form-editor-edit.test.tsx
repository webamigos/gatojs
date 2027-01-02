import { act, fireEvent, screen, waitFor } from "@testing-library/react";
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

import { answerQuestion } from "@/test/confirm-dialog";
import type { InquiryFormDetails } from "../../contracts/form.types";
import { FormEditor } from "../form-editor";
import {
  answerLater,
  button,
  CHANGED,
  CHANGED_TEXT,
  choose,
  combobox,
  commands,
  CONFIRMATION,
  MEMBERS,
  formOf,
  navigate,
  NEW_VERSION,
  OLGA_ID,
  openWithRefresh,
  page,
  prepareBrowser,
  refresh,
  resetInquiriesUi,
  retype,
  textbox,
  toast,
  WEBSITE,
  type AppOptions,
  type User,
} from "./inquiries-ui-fixture";

const RENAMED: InquiryFormDetails = {
  ...WEBSITE,
  title: "Our website",
  phoneField: "required",
  version: NEW_VERSION,
};

let inDatabase: InquiryFormDetails;

function show(form: InquiryFormDetails, options: AppOptions = {}): User {
  inDatabase = form;
  return openWithRefresh(
    () => (
      <FormEditor form={inDatabase} members={MEMBERS} currentUserId={OLGA_ID} />
    ),
    options,
  );
}

async function saveTitle(user: User, title: string) {
  await retype(user, textbox(/^Title/), title);
  await user.click(button("Save"));
}

async function refusedBecauseOfRenamed(): Promise<User> {
  const user = show(WEBSITE);
  inDatabase = RENAMED;
  commands.updateForm.mockResolvedValueOnce(CHANGED);
  await saveTitle(user, "Shop");
  await screen.findByRole("alert");
  return user;
}

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the editor of a saved form", () => {
  it("shows the saved values", () => {
    show(WEBSITE);

    expect(textbox(/^Title/)).toHaveValue("Website");
    expect(textbox(/^Text above the form/)).toHaveValue(
      "Tell us what you need",
    );
    expect(textbox(/^Text of the consent/)).toHaveValue(
      "I agree to everything",
    );
    expect(combobox(/^Language of the form/)).toHaveTextContent(/^en/i);
    expect(combobox(/^Name/)).toHaveTextContent("Optional");
    expect(combobox(/^Phone/)).toHaveTextContent("Do not ask");
    expect(combobox(/^Company/)).toHaveTextContent("Required");
  });

  it("shows empty fields for texts that the form does not have", () => {
    show({ ...WEBSITE, introduction: null, consentText: null });

    expect(textbox(/^Text above the form/)).toHaveValue("");
    expect(textbox(/^Text of the consent/)).toHaveValue("");
  });

  it("sends the id, the version and every value, and only them", async () => {
    const user = show(WEBSITE);
    await choose(user, /^Phone/, "Required");

    await saveTitle(user, "Shop");

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Form saved"]]),
    );
    expect(commands.updateForm.mock.calls).toEqual([
      [
        {
          id: "0190a000-0000-7000-8000-000000000001",
          version: "2027-03-01T10:00:00.123Z",
          title: "Shop",
          introduction: "Tell us what you need",
          consentText: "I agree to everything",
          locale: "en",
          nameField: "optional",
          phoneField: "required",
          companyField: "required",
          isConfirmationOn: false,
          notifiedUserIds: ["0190a000-0000-7000-8000-0000000000c2"],
        },
      ],
    ]);
    expect(commands.createForm).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("loads the page again after it is saved", async () => {
    const user = show(WEBSITE);

    await saveTitle(user, "Shop");

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(navigate).not.toHaveBeenCalled();
  });

  it("goes with the fresh version when it is saved for the second time", async () => {
    const user = show(WEBSITE);
    inDatabase = { ...WEBSITE, title: "Shop", version: NEW_VERSION };
    await saveTitle(user, "Shop");
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());

    await saveTitle(user, "Shop in Leeds");

    await waitFor(() => expect(commands.updateForm).toHaveBeenCalledTimes(2));
    expect(commands.updateForm.mock.calls[1]?.[0]).toMatchObject({
      title: "Shop in Leeds",
      version: "2027-03-01T10:05:00.000Z",
    });
  });

  it.each([
    ["en", /^Language of the form/, "English", "Polish"],
    ["pl", /^Język formularza/, "angielski", "polski"],
  ] as const)(
    "names the languages in the language of the page, %s",
    async (locale, field, english, polish) => {
      const user = show(WEBSITE, { locale });
      expect(combobox(field)).toHaveTextContent(english);

      await choose(user, field, polish);

      expect(combobox(field)).toHaveTextContent(polish);
    },
  );

  it("does not make the browser leave the page on submit", () => {
    show({ ...WEBSITE, title: "" });

    expect(fireEvent.submit(formOf(button("Save")))).toBe(false);
  });

  it("sends nothing while it is being saved, also without the button", async () => {
    const answer = answerLater(commands.updateForm);
    show(WEBSITE);
    const form = formOf(button("Save"));

    fireEvent.submit(form);
    await waitFor(() => expect(commands.updateForm).toHaveBeenCalledOnce());
    fireEvent.submit(form);

    await answer({ success: true });
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.updateForm).toHaveBeenCalledOnce();
  });

  it("is not sent without a title", async () => {
    const user = show(WEBSITE);
    await user.clear(textbox(/^Title/));

    await user.click(button("Save"));

    expect(textbox(/^Title/)).toHaveAccessibleDescription(
      "Type a title of at most 120 characters",
    );
    expect(commands.updateForm).not.toHaveBeenCalled();
  });

  it("sends the confirmation of the organization in service mode", async () => {
    const user = show(WEBSITE, { serviceMode: true });
    await saveTitle(user, "Shop");
    expect(commands.updateForm).not.toHaveBeenCalled();

    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.updateForm).toHaveBeenCalledOnce());
    expect(commands.updateForm.mock.calls[0]?.[1]).toEqual(CONFIRMATION);
  });
});

describe("a form that somebody else saved first", () => {
  it("shows the notice instead of a message and keeps what was typed", async () => {
    await refusedBecauseOfRenamed();

    expect(screen.getByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(textbox(/^Title/)).toHaveValue("Shop");
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the fresh values after the button of the notice, and saves with their version", async () => {
    const user = await refusedBecauseOfRenamed();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(textbox(/^Title/)).toHaveValue("Our website"));
    expect(combobox(/^Phone/)).toHaveTextContent("Required");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await saveTitle(user, "Shop");
    await waitFor(() => expect(commands.updateForm).toHaveBeenCalledTimes(2));
    expect(commands.updateForm.mock.calls[1]?.[0]).toMatchObject({
      title: "Shop",
      phoneField: "required",
      version: "2027-03-01T10:05:00.000Z",
    });
  });

  it("keeps what was typed and the old version after a refresh that nobody asked for", async () => {
    const user = show(WEBSITE);
    await retype(user, textbox(/^Title/), "Shop");

    inDatabase = RENAMED;
    act(() => page.refresh());

    expect(textbox(/^Title/)).toHaveValue("Shop");
    await user.click(button("Save"));
    await waitFor(() => expect(commands.updateForm).toHaveBeenCalledOnce());
    expect(commands.updateForm.mock.calls[0]?.[0]).toMatchObject({
      title: "Shop",
      phoneField: "off",
      version: "2027-03-01T10:00:00.123Z",
    });
  });
});
