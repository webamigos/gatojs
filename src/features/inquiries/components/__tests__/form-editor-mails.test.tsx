import { screen, waitFor, within } from "@testing-library/react";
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

import type { InquiryFormDetails } from "../../contracts/form.types";
import { FormEditor } from "../form-editor";
import {
  button,
  chooseIn,
  combobox,
  commands,
  MARTA_ID,
  MEMBERS,
  OLGA_ID,
  open,
  prepareBrowser,
  region,
  resetInquiriesUi,
  retype,
  STRANGER_ID,
  textbox,
  WEBSITE,
  type AppOptions,
  type User,
} from "./inquiries-ui-fixture";

const PEOPLE = /^Who gets a mail about a new inquiry/;
const NOBODY = "Nobody gets a mail. New inquiries are only on the list.";

const openNew = (currentUserId = OLGA_ID, options: AppOptions = {}) =>
  open(<FormEditor members={MEMBERS} currentUserId={currentUserId} />, options);

const openSaved = (form: InquiryFormDetails = WEBSITE) =>
  open(<FormEditor form={form} members={MEMBERS} currentUserId={OLGA_ID} />);

const confirmation = () =>
  screen.getByRole("switch", { name: "Send a confirmation to the sender" });

const chosen = () =>
  screen
    .queryAllByRole("button", { name: /^Remove: / })
    .map((remove) => remove.getAttribute("aria-label"));

async function saveNew(user: User) {
  await retype(user, textbox(/^Title/), "Website");
  await user.click(button("Save"));
  await waitFor(() => expect(commands.createForm).toHaveBeenCalledOnce());
  return commands.createForm.mock.calls[0]?.[0];
}

async function saveChanged(user: User) {
  await user.click(button("Save"));
  await waitFor(() => expect(commands.updateForm).toHaveBeenCalledOnce());
  return commands.updateForm.mock.calls[0]?.[0];
}

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the mails of a new form", () => {
  it("start with the confirmation on and with the person who adds the form", () => {
    openNew();

    expect(confirmation()).toBeChecked();
    expect(chosen()).toEqual(["Remove: Olga Owner"]);
    expect(screen.queryByText(NOBODY)).toBeNull();
  });

  it("start with nobody when the person who adds the form is not a member", async () => {
    const user = openNew(STRANGER_ID);

    expect(chosen()).toEqual([]);
    expect(within(region("Mails")).getByText(NOBODY)).toBeVisible();
    expect(await saveNew(user)).toMatchObject({
      isConfirmationOn: true,
      notifiedUserIds: [],
    });
  });

  it("explain what is in both mails", () => {
    openNew();

    expect(confirmation()).toHaveAccessibleDescription(
      "The mail has only the name of your organization, and nothing that the sender typed.",
    );
    expect(combobox(PEOPLE)).toHaveAccessibleDescription(
      "The mail has a link to the inquiry, without personal data.",
    );
  });

  it("are in the language of the page", () => {
    openNew(STRANGER_ID, { locale: "pl" });

    const mails = within(region("Maile"));
    expect(
      mails.getByRole("switch", {
        name: "Wysyłaj potwierdzenie do nadawcy",
      }),
    ).toBeChecked();
    expect(
      mails.getByText(
        "Nikt nie dostaje maila. Nowe zapytania są tylko na liście.",
      ),
    ).toBeVisible();
  });

  it("are saved as the person sets them", async () => {
    const user = openNew();
    await user.click(confirmation());
    await chooseIn(user, combobox(PEOPLE), "Marta Nowak");
    await user.click(button("Remove: Olga Owner"));

    expect(await saveNew(user)).toMatchObject({
      isConfirmationOn: false,
      notifiedUserIds: ["0190a000-0000-7000-8000-0000000000c2"],
    });
  });
});

describe("the mails of a saved form", () => {
  it.each([
    [true, [OLGA_ID, MARTA_ID], ["Remove: Olga Owner", "Remove: Marta Nowak"]],
    [false, [MARTA_ID], ["Remove: Marta Nowak"]],
    [false, [], []],
  ])(
    "show the saved switch %s and people, not the person who looks",
    (isConfirmationOn, notifiedUserIds, names) => {
      openSaved({ ...WEBSITE, isConfirmationOn, notifiedUserIds });

      expect(confirmation().getAttribute("aria-checked")).toBe(
        String(isConfirmationOn),
      );
      expect(chosen().toSorted()).toEqual(names.toSorted());
    },
  );

  it("can have two people added one after another", async () => {
    const user = openSaved({ ...WEBSITE, notifiedUserIds: [] });
    await chooseIn(user, combobox(PEOPLE), "Marta Nowak");
    expect(combobox(PEOPLE)).toHaveValue("");
    await chooseIn(user, combobox(PEOPLE), "Olga Owner");

    expect(await saveChanged(user)).toMatchObject({
      notifiedUserIds: [
        "0190a000-0000-7000-8000-0000000000c2",
        "0190a000-0000-7000-8000-0000000000c1",
      ],
    });
  });

  it("can lose the last person and turn the confirmation on", async () => {
    const user = openSaved();
    await user.click(button("Remove: Marta Nowak"));
    await user.click(confirmation());

    expect(screen.getByText(NOBODY)).toBeVisible();
    expect(await saveChanged(user)).toMatchObject({
      isConfirmationOn: true,
      notifiedUserIds: [],
    });
  });
});
