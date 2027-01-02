import { screen, waitFor } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./contacts-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);
vi.mock("../../services/commands/create-person-command", async () => ({
  createPersonCommand: (await import("./contacts-ui-fixture")).commands
    .createPerson,
}));
vi.mock("../../services/commands/link-person-command", async () => ({
  linkPersonCommand: (await import("./contacts-ui-fixture")).commands
    .linkPerson,
}));
vi.mock("../../services/commands/unlink-person-command", async () => ({
  unlinkPersonCommand: (await import("./contacts-ui-fixture")).commands
    .unlinkPerson,
}));
vi.mock("../../services/commands/set-primary-person-command", async () => ({
  setPrimaryPersonCommand: (await import("./contacts-ui-fixture")).commands
    .setPrimary,
}));

import { answerQuestion } from "@/test/confirm-dialog";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { createPersonSchema } from "../../contracts/person.schemas";
import { findDialog, openPeople, type User } from "./company-people-fixture";
import {
  ANNA_ID,
  answerLater,
  button,
  commands,
  JAN_ID,
  MARTA_ID,
  prepareBrowser,
  refresh,
  resetContactsUi,
  toast,
} from "./contacts-ui-fixture";

const fetchPeople =
  vi.fn<(address: string, init?: RequestInit) => Promise<Response>>();

const FOUND: Record<string, SelectOption[]> = {
  "": [{ value: JAN_ID, label: "Jan Kowalski" }],
  nowak: [{ value: MARTA_ID, label: "Marta Nowak" }],
  anna: [{ value: ANNA_ID, label: "Anna Zielińska" }],
};

const JOB_TITLE_PROBLEM = "Enter up to 100 characters";

async function openLinkDialog() {
  const user = openPeople();
  await user.click(button("Link a person"));
  return { user, dialog: await findDialog("Link a person") };
}

type Dialog = Awaited<ReturnType<typeof findDialog>>;

async function choose(user: User, dialog: Dialog, text: string, name: string) {
  const person = dialog.getByRole("combobox", { name: /^Person/ });
  await user.clear(person);
  await user.type(person, text);
  await user.click(await screen.findByRole("option", { name }));
}

const chooseMarta = (user: User, dialog: Dialog) =>
  choose(user, dialog, "nowak", "Marta Nowak");

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  fetchPeople.mockReset().mockImplementation(async (address) =>
    Response.json({
      options: FOUND[address.split("?query=")[1] ?? ""] ?? [],
      hasMore: false,
    }),
  );
  vi.stubGlobal("fetch", fetchPeople);
});

afterEach(() => vi.unstubAllGlobals());

describe("linking a person to a company", () => {
  it("looks for the person on the server and sends the person with the job title", async () => {
    const { user, dialog } = await openLinkDialog();

    await chooseMarta(user, dialog);
    await user.type(dialog.getByRole("textbox", { name: "Job title" }), "Boss");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fetchPeople.mock.calls.at(-1)?.[0]).toBe(
      "/api/contacts/people/options?query=nowak",
    );
    expect(commands.linkPerson.mock.calls).toEqual([
      [
        {
          companyId: "0190a000-0000-7000-8000-000000000001",
          personId: "0190a000-0000-7000-8000-0000000000b1",
          jobTitle: "Boss",
        },
      ],
    ]);
    expect(toast.success.mock.calls).toEqual([["Saved"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("needs a person, and says so at the field", async () => {
    const { user, dialog } = await openLinkDialog();
    const person = dialog.getByRole("combobox", { name: /^Person/ });
    expect(person).toBeRequired();

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(person).toHaveAccessibleDescription(
        "Choose a person from the list",
      ),
    );
    expect(person).toHaveAttribute("aria-invalid", "true");
    expect(person).toHaveFocus();
    expect(dialog.queryByText(JOB_TITLE_PROBLEM)).toBeNull();
    expect(commands.linkPerson).not.toHaveBeenCalled();
  });

  it("refuses a job title that is too long, at its field", async () => {
    const { user, dialog } = await openLinkDialog();
    await chooseMarta(user, dialog);
    const jobTitle = dialog.getByRole("textbox", { name: "Job title" });
    await user.click(jobTitle);
    await user.paste("x".repeat(101));

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(jobTitle).toHaveAccessibleDescription(JOB_TITLE_PROBLEM),
    );
    await waitFor(() => expect(jobTitle).toHaveFocus());
    expect(dialog.queryByText("Choose a person from the list")).toBeNull();
    expect(commands.linkPerson).not.toHaveBeenCalled();
  });

  it("refuses a person who is already in the company, until another is chosen", async () => {
    const { user, dialog } = await openLinkDialog();
    const person = dialog.getByRole("combobox", { name: /^Person/ });
    await choose(user, dialog, "anna", "Anna Zielińska");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(person).toHaveAccessibleDescription(
        "This person is already in the company",
      ),
    );
    expect(person).toHaveAttribute("aria-invalid", "true");
    expect(person).toHaveFocus();
    expect(commands.linkPerson).not.toHaveBeenCalled();

    await chooseMarta(user, dialog);
    expect(person).not.toHaveAccessibleDescription();
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(commands.linkPerson).toHaveBeenCalledTimes(1));
    expect(commands.linkPerson.mock.calls[0]?.[0]).toMatchObject({
      personId: "0190a000-0000-7000-8000-0000000000b1",
    });
  });

  it("keeps the dialog and the values after a refusal", async () => {
    commands.linkPerson.mockResolvedValue({
      success: false,
      code: "contacts.person-not-found",
      error: "There is no such person",
    });
    const { user, dialog } = await openLinkDialog();
    await chooseMarta(user, dialog);

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([["There is no such person"]]),
    );
    expect(dialog.getByRole("combobox", { name: /^Person/ })).toHaveValue(
      "Marta Nowak",
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("sends nothing after a cancel, and gives the focus back", async () => {
    const { user, dialog } = await openLinkDialog();

    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.linkPerson).not.toHaveBeenCalled();
    await waitFor(() => expect(button("Link a person")).toHaveFocus());
  });
});

describe("the job title of a person in a company", () => {
  it("is changed for the same person, without a choice of a person", async () => {
    const user = openPeople();
    await user.click(button("Job title: Anna Zielińska"));
    const dialog = await findDialog("Job title: Anna Zielińska");
    const jobTitle = dialog.getByRole("textbox", { name: "Job title" });
    expect(jobTitle).toHaveValue("Accountant");
    expect(dialog.queryByRole("combobox")).toBeNull();

    await user.clear(jobTitle);
    await user.type(jobTitle, "Chief accountant{Enter}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.linkPerson.mock.calls).toEqual([
      [
        {
          companyId: "0190a000-0000-7000-8000-000000000001",
          personId: "0190a000-0000-7000-8000-0000000000e1",
          jobTitle: "Chief accountant",
        },
      ],
    ]);
    expect(fetchPeople).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("is empty for a person without one, also after the dialog of somebody else", async () => {
    const user = openPeople();
    await user.click(button("Job title: Anna Zielińska"));
    const anna = await findDialog("Job title: Anna Zielińska");
    await user.click(anna.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(button("Job title: Piotr"));

    const piotr = await findDialog("Job title: Piotr");
    expect(piotr.getByRole("textbox", { name: "Job title" })).toHaveValue("");
  });
});

describe("adding a new person to a company", () => {
  async function openNewDialog({ serviceMode = false } = {}) {
    const user = openPeople({ serviceMode });
    await user.click(button("Add a person"));
    return { user, dialog: await findDialog("New person") };
  }

  it("sends the person together with the company and the job title", async () => {
    const { user, dialog } = await openNewDialog();
    for (const [label, text] of [
      ["First name", "Ewa"],
      ["Last name", "Lis"],
      ["Email", "ewa@mail.test"],
      ["Phone", "600"],
      ["Job title", "Boss"],
    ] as const) {
      await user.type(dialog.getByRole("textbox", { name: label }), text);
    }

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.createPerson.mock.calls).toEqual([
      [
        expect.objectContaining({
          firstName: "Ewa",
          lastName: "Lis",
          email: "ewa@mail.test",
          phone: "600",
          company: {
            id: "0190a000-0000-7000-8000-000000000001",
            jobTitle: "Boss",
          },
        }),
      ],
    ]);
    expect(commands.linkPerson).not.toHaveBeenCalled();
    expect(toast.success.mock.calls).toEqual([["Person added"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("has no address, and sends a person without one", async () => {
    const { user, dialog } = await openNewDialog();
    expect(dialog.getAllByRole("textbox")).toHaveLength(5);
    expect(dialog.queryByRole("combobox")).toBeNull();
    expect(dialog.queryByText("Address")).toBeNull();
    await user.type(dialog.getByRole("textbox", { name: "Last name" }), "Lis");

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(commands.createPerson).toHaveBeenCalledTimes(1));
    const sent = createPersonSchema.parse(
      commands.createPerson.mock.calls[0]?.[0],
    );
    expect([undefined, null]).toContain(sent.street);
    expect([undefined, null]).toContain(sent.postalCode);
    expect([undefined, null]).toContain(sent.city);
    expect([undefined, null]).toContain(sent.country);
  });

  it("needs a name, and says so at the last name", async () => {
    const { user, dialog } = await openNewDialog();
    await user.type(dialog.getByRole("textbox", { name: "Job title" }), "Boss");

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(
        dialog.getByRole("textbox", { name: "Last name" }),
      ).toHaveAccessibleDescription(
        "Enter a first name or a last name, up to 100 characters",
      ),
    );
    expect(commands.createPerson).not.toHaveBeenCalled();
  });

  it("refuses a job title that is too long, at its field", async () => {
    const { user, dialog } = await openNewDialog();
    await user.type(dialog.getByRole("textbox", { name: "Last name" }), "Lis");
    const jobTitle = dialog.getByRole("textbox", { name: "Job title" });
    await user.click(jobTitle);
    await user.paste("x".repeat(101));

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(jobTitle).toHaveAccessibleDescription(JOB_TITLE_PROBLEM),
    );
    await waitFor(() => expect(jobTitle).toHaveFocus());
    expect(commands.createPerson).not.toHaveBeenCalled();
  });

  it("is sent once, and the dialog waits for the answer", async () => {
    const answer = answerLater(commands.createPerson);
    const { user, dialog } = await openNewDialog();
    const lastName = dialog.getByRole("textbox", { name: "Last name" });
    await user.type(lastName, "Lis");

    await user.dblClick(dialog.getByRole("button", { name: "Save" }));
    await user.type(lastName, "{Enter}");
    await user.keyboard("{Escape}");

    expect(commands.createPerson).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(lastName).toHaveAttribute("readonly");

    await answer({ success: false, error: "No" });

    await waitFor(() => expect(lastName).not.toHaveAttribute("readonly"));
    expect(lastName).toHaveValue("Lis");
  });

  it("stays open when the question of service mode is cancelled", async () => {
    const { user, dialog } = await openNewDialog({ serviceMode: true });
    await user.type(dialog.getByRole("textbox", { name: "Last name" }), "Lis");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await answerQuestion("Service mode", "Cancel");

    expect(commands.createPerson).not.toHaveBeenCalled();
    expect(dialog.getByRole("textbox", { name: "Last name" })).toHaveValue(
      "Lis",
    );
  });
});
