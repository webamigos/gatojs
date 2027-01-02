import { screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { ANNA, openPeople, PIOTR } from "./company-people-fixture";
import {
  answerLater,
  button,
  commands,
  prepareBrowser,
  refresh,
  resetContactsUi,
  shownLines,
  toast,
} from "./contacts-ui-fixture";

const UNLINK_PIOTR = "Unlink Piotr from this company?";

beforeAll(prepareBrowser);

beforeEach(resetContactsUi);

describe("the people of a company", () => {
  it("are a list with the job title, the email and the phone, and one main person", () => {
    openPeople({ canEdit: false });

    const list = within(screen.getByRole("list", { name: "People" }));
    const [anna, piotr] = list.getAllByRole("listitem");
    expect(shownLines(anna!)).toEqual([
      "Anna Zielińska",
      "Main person",
      "Accountant · anna@mail.test · +48 600 300 400",
    ]);
    expect(shownLines(piotr!)).toEqual(["Piotr", "–"]);
    expect(list.getByRole("link", { name: "Anna Zielińska" })).toHaveAttribute(
      "href",
      "/contacts/people/0190a000-0000-7000-8000-0000000000e1",
    );
  });

  it("have no empty place for a missing job title or email", () => {
    openPeople({ people: [{ ...PIOTR, phone: "+48 600 500 600" }] });

    expect(screen.getByText("+48 600 500 600")).toBeVisible();
  });

  it("show texts that look like HTML as text", () => {
    openPeople({
      people: [{ ...PIOTR, name: "<b>Piotr</b>", jobTitle: "<i>Boss</i>" }],
    });

    expect(screen.getByRole("link", { name: "<b>Piotr</b>" })).toBeVisible();
    expect(screen.getByText("<i>Boss</i>")).toBeVisible();
  });

  it("have a text instead of a list when there are none", () => {
    openPeople({ people: [] });

    expect(screen.getByText("No people in this company yet.")).toBeVisible();
    expect(screen.queryByRole("list")).toBeNull();
    expect(button("Link a person")).toBeVisible();
    expect(button("Add a person")).toBeVisible();
  });

  it("have buttons that name the action and the person", () => {
    openPeople();

    expect(
      screen
        .getAllByRole("button")
        .map(
          (element) =>
            element.getAttribute("aria-label") ?? element.textContent,
        ),
    ).toEqual([
      "Link a person",
      "Add a person",
      "Not main: Anna Zielińska",
      "Job title: Anna Zielińska",
      "Unlink: Anna Zielińska",
      "Make main: Piotr",
      "Job title: Piotr",
      "Unlink: Piotr",
    ]);
  });

  it.each([[[ANNA, PIOTR]], [[]]])(
    "have no buttons for a person who may not edit",
    (people) => {
      openPeople({ people, canEdit: false });

      expect(screen.getByRole("heading", { name: "People" })).toBeVisible();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );
});

describe("the main person of a company", () => {
  it.each([
    ["Make main: Piotr", "0190a000-0000-7000-8000-0000000000e2"],
    ["Not main: Anna Zielińska", null],
  ])("is changed by %s, which sends the person %s", async (name, personId) => {
    const user = openPeople();

    await user.click(button(name));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.setPrimary.mock.calls).toEqual([
      [{ companyId: "0190a000-0000-7000-8000-000000000001", personId }],
    ]);
    expect(toast.success.mock.calls).toEqual([["Main person saved"]]);
  });

  it("is not reported as saved after a refusal", async () => {
    commands.setPrimary.mockResolvedValue({
      success: false,
      code: "contacts.person-not-linked",
      error: "This person is not linked to the company",
    });
    const user = openPeople();

    await user.click(button("Make main: Piotr"));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["This person is not linked to the company"],
      ]),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is sent once, and nobody else can be changed until the answer", async () => {
    const answer = answerLater(commands.setPrimary);
    const user = openPeople();

    await user.dblClick(button("Make main: Piotr"));
    await user.click(button("Not main: Anna Zielińska"));
    await user.click(button("Unlink: Anna Zielińska"));

    expect(commands.setPrimary).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();

    await answer({ success: true });
    await user.click(button("Not main: Anna Zielińska"));

    await waitFor(() => expect(commands.setPrimary).toHaveBeenCalledTimes(2));
  });

  it("waits for the confirmation in service mode", async () => {
    const user = openPeople({ serviceMode: true });
    await user.click(button("Make main: Piotr"));
    await answerQuestion("Service mode", "Cancel");
    expect(commands.setPrimary).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();

    await user.click(button("Make main: Piotr"));
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.setPrimary).toHaveBeenCalledTimes(1));
    expect(commands.setPrimary.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});

describe("unlinking a person from a company", () => {
  it("asks first, and then sends the company and the person", async () => {
    const user = openPeople();

    await user.click(button("Unlink: Piotr"));
    expect(await findQuestion(UNLINK_PIOTR)).toHaveAccessibleDescription(
      "The person stays on the list of people.",
    );
    expect(commands.unlinkPerson).not.toHaveBeenCalled();
    await answerQuestion(UNLINK_PIOTR, "Unlink");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.unlinkPerson.mock.calls).toEqual([
      [
        {
          companyId: "0190a000-0000-7000-8000-000000000001",
          personId: "0190a000-0000-7000-8000-0000000000e2",
        },
      ],
    ]);
    expect(toast.success.mock.calls).toEqual([["Person unlinked"]]);
  });

  it("sends nothing after a cancel, and gives the focus back", async () => {
    const user = openPeople();

    await user.click(button("Unlink: Piotr"));
    await answerQuestion(UNLINK_PIOTR, "Cancel");

    await waitFor(() => expect(button("Unlink: Piotr")).toHaveFocus());
    expect(commands.unlinkPerson).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("tells about a lost connection", async () => {
    commands.unlinkPerson.mockRejectedValue(new Error("offline"));
    const user = openPeople();

    await user.click(button("Unlink: Piotr"));
    await answerQuestion(UNLINK_PIOTR, "Unlink");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
