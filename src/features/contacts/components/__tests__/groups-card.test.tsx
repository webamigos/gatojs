import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./contacts-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);
vi.mock("../../services/commands/save-group-command", async () => ({
  saveGroupCommand: (await import("./contacts-ui-fixture")).commands.saveGroup,
}));
vi.mock("../../services/commands/delete-group-command", async () => ({
  deleteGroupCommand: (await import("./contacts-ui-fixture")).commands
    .deleteGroup,
}));

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import type { GroupRow } from "../../contracts/group.types";
import { GroupsCard } from "../groups-card";
import {
  answerLater,
  button,
  commands,
  inContactsApp,
  PARTNERS_ID,
  prepareBrowser,
  refresh,
  RESELLERS_ID,
  resetContactsUi,
  toast,
  type Locale,
} from "./contacts-ui-fixture";

const PARTNERS: GroupRow = {
  id: PARTNERS_ID,
  name: "Partners",
  companyCount: 2,
};
const RESELLERS: GroupRow = {
  id: RESELLERS_ID,
  name: "Resellers",
  companyCount: 0,
};

interface CardOptions {
  groups?: GroupRow[];
  canManage?: boolean;
  locale?: Locale;
  serviceMode?: boolean;
}

function openCard({
  groups = [PARTNERS, RESELLERS],
  canManage = true,
  ...options
}: CardOptions = {}) {
  render(
    inContactsApp(
      <GroupsCard groups={groups} canManage={canManage} />,
      options,
    ),
  );
  return userEvent.setup();
}

async function openGroup(press: string, title: string) {
  const user = openCard();
  await user.click(button(press));
  const dialog = within(await screen.findByRole("dialog", { name: title }));
  return {
    user,
    dialog,
    name: dialog.getByRole("textbox", { name: /^Name/ }),
    save: dialog.getByRole("button", { name: "Save" }),
  };
}

beforeAll(prepareBrowser);

beforeEach(resetContactsUi);

describe("the groups of companies", () => {
  it("lead to the companies of the group", () => {
    openCard();

    expect(screen.getByRole("link", { name: "Partners" })).toHaveAttribute(
      "href",
      "/contacts/companies?groupId=0190a000-0000-7000-8000-0000000000d1",
    );
    expect(screen.getByRole("link", { name: "Resellers" })).toHaveAttribute(
      "href",
      "/contacts/companies?groupId=0190a000-0000-7000-8000-0000000000d2",
    );
  });

  it.each([
    ["en", 0, "No companies"],
    ["en", 1, "1 company"],
    ["en", 2, "2 companies"],
    ["pl", 0, "Brak firm"],
    ["pl", 1, "1 firma"],
    ["pl", 2, "2 firmy"],
    ["pl", 5, "5 firm"],
    ["pl", 12, "12 firm"],
    ["pl", 22, "22 firmy"],
  ] as const)(
    "in %s with %i companies say %s",
    (locale, companyCount, text) => {
      openCard({ locale, groups: [{ ...PARTNERS, companyCount }] });

      expect(screen.getByText(text)).toBeVisible();
    },
  );

  it("can be changed, but deleted only without companies", () => {
    openCard();

    expect(
      screen
        .getAllByRole("button")
        .map(
          (element) =>
            element.getAttribute("aria-label") ?? element.textContent,
        ),
    ).toEqual([
      "Add a group",
      "Change: Partners",
      "Change: Resellers",
      "Delete: Resellers",
    ]);
  });

  it("are only shown to a person who may not manage them", () => {
    openCard({ canManage: false });

    expect(screen.getByRole("link", { name: "Resellers" })).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("have a text instead of a list when there are none", () => {
    openCard({ groups: [] });

    expect(screen.getByText("No groups yet.")).toBeVisible();
    expect(screen.queryByRole("list")).toBeNull();
    expect(button("Add a group")).toBeVisible();
  });
});

describe("adding and changing a group", () => {
  it("sends the name of a new group", async () => {
    const { user, name, save } = await openGroup("Add a group", "New group");
    expect(name).toHaveValue("");
    expect(name).toBeRequired();
    await user.type(name, "Suppliers");

    await user.click(save);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.saveGroup.mock.calls).toEqual([
      [{ id: undefined, name: "Suppliers" }],
    ]);
    expect(toast.success.mock.calls).toEqual([["Group saved"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("sends the id of a group with its new name", async () => {
    const { user, name } = await openGroup(
      "Change: Partners",
      "Change the group",
    );
    expect(name).toHaveValue("Partners");

    await user.clear(name);
    await user.type(name, "Friends{Enter}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.saveGroup.mock.calls).toEqual([
      [{ id: "0190a000-0000-7000-8000-0000000000d1", name: "Friends" }],
    ]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an empty text", ""],
    ["spaces", "   "],
    ["81 characters", "x".repeat(81)],
  ])("does not send a name that is %s", async (_, text) => {
    const { user, name, save } = await openGroup("Add a group", "New group");
    await user.click(name);
    await user.paste(text);

    await user.click(save);

    await waitFor(() =>
      expect(name).toHaveAccessibleDescription(
        "Enter a name of up to 80 characters",
      ),
    );
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveFocus();
    expect(commands.saveGroup).not.toHaveBeenCalled();
  });

  it("keeps the dialog and the name when the name is taken", async () => {
    commands.saveGroup.mockResolvedValue({
      success: false,
      code: "contacts.group-name-taken",
      error: "A group with this name exists",
    });
    const { user, name, save } = await openGroup("Add a group", "New group");
    await user.type(name, "Partners");

    await user.click(save);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["A group with this name exists"],
      ]),
    );
    expect(name).toBeInTheDocument();
    expect(name).toHaveValue("Partners");
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("sends the name once", async () => {
    const answer = answerLater(commands.saveGroup);
    const { user, name, save } = await openGroup("Add a group", "New group");
    await user.type(name, "Suppliers");

    await user.dblClick(save);
    await user.type(name, "{Enter}");

    expect(commands.saveGroup).toHaveBeenCalledTimes(1);
    await answer({ success: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("sends nothing after a cancel, and gives the focus back", async () => {
    const { user, dialog, name } = await openGroup(
      "Change: Partners",
      "Change the group",
    );
    await user.type(name, "x");

    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(button("Change: Partners")).toHaveFocus());
    expect(commands.saveGroup).not.toHaveBeenCalled();
  });
});

describe("deleting a group", () => {
  const QUESTION = "Delete the group Resellers?";

  it("asks first, and then sends the group", async () => {
    const user = openCard();

    await user.click(button("Delete: Resellers"));
    await findQuestion(QUESTION);
    expect(commands.deleteGroup).not.toHaveBeenCalled();
    await answerQuestion(QUESTION, "Delete");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.deleteGroup.mock.calls).toEqual([
      [{ id: "0190a000-0000-7000-8000-0000000000d2" }],
    ]);
    expect(toast.success.mock.calls).toEqual([["Group deleted"]]);
  });

  it("sends nothing after a cancel", async () => {
    const user = openCard();

    await user.click(button("Delete: Resellers"));
    await answerQuestion(QUESTION, "Cancel");

    expect(commands.deleteGroup).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the reason when a company took the group in the meantime", async () => {
    commands.deleteGroup.mockResolvedValue({
      success: false,
      code: "contacts.group-in-use",
      error: "This group is in use",
    });
    const user = openCard();

    await user.click(button("Delete: Resellers"));
    await answerQuestion(QUESTION, "Delete");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([["This group is in use"]]),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("is sent with the confirmation of service mode", async () => {
    const user = openCard({ serviceMode: true });

    await user.click(button("Delete: Resellers"));
    await answerQuestion(QUESTION, "Delete");
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.deleteGroup).toHaveBeenCalledTimes(1));
    expect(commands.deleteGroup.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
