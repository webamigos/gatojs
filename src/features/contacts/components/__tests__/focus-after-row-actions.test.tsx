import type { ReactElement } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
vi.mock("../../services/commands/save-group-command", async () => ({
  saveGroupCommand: (await import("./contacts-ui-fixture")).commands.saveGroup,
}));
vi.mock("../../services/commands/delete-group-command", async () => ({
  deleteGroupCommand: (await import("./contacts-ui-fixture")).commands
    .deleteGroup,
}));
vi.mock("../../services/commands/save-follow-up-reason-command", async () => ({
  saveFollowUpReasonCommand: (await import("./contacts-ui-fixture")).commands
    .saveReason,
}));
vi.mock("../../services/commands/add-follow-up-reasons-command", async () => ({
  addFollowUpReasonsCommand: (await import("./contacts-ui-fixture")).commands
    .addReasons,
}));
vi.mock(
  "../../services/commands/delete-follow-up-reason-command",
  async () => ({
    deleteFollowUpReasonCommand: (await import("./contacts-ui-fixture"))
      .commands.deleteReason,
  }),
);

import { answerQuestion } from "@/test/confirm-dialog";
import type { FollowUpReasonRow } from "../../contracts/follow-up.types";
import type { GroupRow } from "../../contracts/group.types";
import type { CompanyPersonRow } from "../../contracts/person.types";
import { CompanyPeople } from "../company-people";
import { FollowUpReasonsCard } from "../follow-up-reasons-card";
import { GroupsCard } from "../groups-card";
import { ANNA, PIOTR } from "./company-people-fixture";
import {
  answerLater,
  button,
  commands,
  COMPANY_ID,
  inContactsApp,
  JAN_ID,
  page,
  prepareBrowser,
  refresh,
  resetContactsUi,
} from "./contacts-ui-fixture";

const EWA: CompanyPersonRow = { ...PIOTR, id: JAN_ID, name: "Ewa" };

const GROUP = (id: string, name: string, companyCount = 0): GroupRow => ({
  id: `0190a000-0000-7000-8000-0000000000${id}`,
  name,
  companyCount,
});
const ALFA = GROUP("f1", "Alfa");
const BETA = GROUP("f2", "Beta");
const GAMMA = GROUP("f3", "Gamma");
const USED = GROUP("f4", "Used", 2);

const REASON = (
  id: string,
  name: string,
  isUsed = false,
): FollowUpReasonRow => ({
  id: `0190a000-0000-7000-8000-0000000000${id}`,
  name,
  isUsed,
});
const FIRST_REASON = REASON("a1", "First");
const USED_REASON = REASON("a2", "Second", true);
const LAST_REASON = REASON("a3", "Third");

const people = (rows: CompanyPersonRow[]) => (
  <CompanyPeople companyId={COMPANY_ID} people={rows} canEdit />
);
const groups = (rows: GroupRow[]) => <GroupsCard groups={rows} canManage />;

const reasons = (rows: FollowUpReasonRow[]) => (
  <FollowUpReasonsCard reasons={rows} canManage />
);

function openCard(before: ReactElement, afterRefresh = before) {
  const { rerender } = render(inContactsApp(before));
  page.refresh = () => rerender(inContactsApp(afterRefresh));
  return userEvent.setup();
}

async function unlink(
  name: string,
  rows: CompanyPersonRow[],
  left: CompanyPersonRow[],
) {
  const user = openCard(people(rows), people(left));
  await user.click(button(`Unlink: ${name}`));
  await answerQuestion(`Unlink ${name} from this company?`, "Unlink");
  await waitFor(() => expect(screen.queryByText(name)).toBeNull());
}

async function remove(name: string, rows: GroupRow[], left: GroupRow[]) {
  const user = openCard(groups(rows), groups(left));
  await user.click(button(`Delete: ${name}`));
  await answerQuestion(`Delete the group ${name}?`, "Delete");
  await waitFor(() => expect(screen.queryByText(name)).toBeNull());
}

beforeAll(prepareBrowser);

beforeEach(resetContactsUi);

describe("the focus after a person is unlinked", () => {
  it.each([
    [
      "the next person",
      "Piotr",
      [ANNA, PIOTR, EWA],
      [ANNA, EWA],
      "Unlink: Ewa",
    ],
    [
      "the previous person after the last one",
      "Ewa",
      [ANNA, PIOTR, EWA],
      [ANNA, PIOTR],
      "Unlink: Piotr",
    ],
  ])("goes to %s", async (_, name, rows, left, focused) => {
    await unlink(name, rows, left);

    await waitFor(() => expect(button(focused)).toHaveFocus());
  });

  it("goes to the empty list when nobody is left", async () => {
    await unlink("Piotr", [PIOTR], []);

    await waitFor(() =>
      expect(document.activeElement).toHaveTextContent(
        /^No people in this company yet\.$/,
      ),
    );
  });

  it("stays on the button when the person is not unlinked", async () => {
    commands.unlinkPerson.mockResolvedValue({ success: false, error: "No" });
    const user = openCard(people([ANNA, PIOTR]));

    await user.click(button("Unlink: Piotr"));
    await answerQuestion("Unlink Piotr from this company?", "Unlink");

    await waitFor(() => expect(commands.unlinkPerson).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(button("Unlink: Piotr")).toHaveFocus());
  });
});

describe("the focus after a group is deleted", () => {
  it.each([
    ["the next group", "Beta", [ALFA, BETA, GAMMA], [ALFA, GAMMA], "Gamma"],
    [
      "the previous group after the last one",
      "Beta",
      [ALFA, BETA],
      [ALFA],
      "Alfa",
    ],
    [
      "the next group that can be deleted",
      "Alfa",
      [ALFA, USED, GAMMA],
      [USED, GAMMA],
      "Gamma",
    ],
  ])("goes to %s", async (_, name, rows, left, focused) => {
    await remove(name, rows, left);

    await waitFor(() => expect(button(`Delete: ${focused}`)).toHaveFocus());
  });

  it.each([
    ["no group", [ALFA], [], /^No groups yet\.$/],
    ["no group that can be deleted", [ALFA, USED], [USED], /^Used2 companies/],
  ])("goes to the list when there is %s left", async (_, rows, left, text) => {
    await remove("Alfa", rows, left);

    await waitFor(() => expect(document.activeElement).toHaveTextContent(text));
  });
});

describe("the focus after a reason is deleted", () => {
  async function removeReason(
    name: string,
    rows: FollowUpReasonRow[],
    left: FollowUpReasonRow[],
  ) {
    const user = openCard(reasons(rows), reasons(left));
    await user.click(button(`Delete: ${name}`));
    await answerQuestion(`Delete the reason ${name}?`, "Delete");
    await waitFor(() => expect(screen.queryByText(name)).toBeNull());
  }

  it.each([
    [
      "the next reason that can be deleted",
      "First",
      [FIRST_REASON, USED_REASON, LAST_REASON],
      [USED_REASON, LAST_REASON],
      "Third",
    ],
    [
      "the previous reason after the last one",
      "Third",
      [FIRST_REASON, LAST_REASON],
      [FIRST_REASON],
      "First",
    ],
  ])("goes to %s", async (_, name, rows, left, focused) => {
    await removeReason(name, rows, left);

    await waitFor(() => expect(button(`Delete: ${focused}`)).toHaveFocus());
  });

  it("goes to the empty list when no reason is left", async () => {
    await removeReason("First", [FIRST_REASON], []);

    await waitFor(() => expect(document.body).not.toHaveFocus());
    expect(document.activeElement).toHaveTextContent("No reasons yet.");
  });
});

describe("the buttons of a row while an action runs", () => {
  it("keep the focus and do nothing for the people of a company", async () => {
    const answer = answerLater(commands.setPrimary);
    const user = openCard(people([ANNA, PIOTR]));
    await user.click(button("Make main: Piotr"));

    for (const name of ["Make main", "Job title", "Unlink"]) {
      expect(button(`${name}: Piotr`)).toHaveAttribute("aria-disabled", "true");
      expect(button(`${name}: Piotr`)).not.toHaveAttribute("disabled");
    }
    expect(button("Make main: Piotr")).toHaveFocus();
    await user.keyboard("{Enter} ");
    await user.click(button("Job title: Piotr"));
    await user.click(button("Unlink: Anna Zielińska"));

    expect(commands.setPrimary).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();

    await answer({ success: true });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(button("Unlink: Piotr")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("keep the focus and do not delete another group", async () => {
    const answer = answerLater(commands.deleteGroup);
    const user = openCard(groups([ALFA, BETA]));
    await user.click(button("Delete: Alfa"));
    await answerQuestion("Delete the group Alfa?", "Delete");
    await waitFor(() => expect(commands.deleteGroup).toHaveBeenCalledTimes(1));

    await waitFor(() => expect(button("Delete: Alfa")).toHaveFocus());
    expect(button("Delete: Alfa")).toHaveAttribute("aria-disabled", "true");
    expect(button("Delete: Alfa")).not.toHaveAttribute("disabled");
    await user.click(button("Delete: Beta"));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(commands.deleteGroup).toHaveBeenCalledTimes(1);

    await answer({ success: false, error: "No" });
  });
});
