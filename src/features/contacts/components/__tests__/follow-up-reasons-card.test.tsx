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

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import type { FollowUpReasonRow } from "../../contracts/follow-up.types";
import { FollowUpReasonsCard } from "../follow-up-reasons-card";
import {
  answerLater,
  button,
  commands,
  inContactsApp,
  NO_ANSWER_ID,
  prepareBrowser,
  QUOTE_SENT_ID,
  refresh,
  resetContactsUi,
  toast,
  type Locale,
} from "./contacts-ui-fixture";

const USED: FollowUpReasonRow = {
  id: QUOTE_SENT_ID,
  name: "Quote sent",
  isUsed: true,
};
const FREE: FollowUpReasonRow = {
  id: NO_ANSWER_ID,
  name: "No answer",
  isUsed: false,
};

interface CardOptions {
  reasons?: FollowUpReasonRow[];
  canManage?: boolean;
  locale?: Locale;
  serviceMode?: boolean;
}

function openCard({
  reasons = [FREE, USED],
  canManage = true,
  ...options
}: CardOptions = {}) {
  render(
    inContactsApp(
      <FollowUpReasonsCard reasons={reasons} canManage={canManage} />,
      options,
    ),
  );
  return userEvent.setup();
}

async function openReason(press: string, title: string) {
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

const buttonNames = () =>
  screen
    .queryAllByRole("button")
    .map(
      (element) => element.getAttribute("aria-label") ?? element.textContent,
    );

beforeAll(prepareBrowser);

beforeEach(resetContactsUi);

describe("the reasons of follow-ups", () => {
  it.each([
    ["en", "Used in open follow-ups"],
    ["pl", "Używany w otwartych powrotach"],
  ] as const)("say in %s which of them are used", (locale, text) => {
    openCard({ locale });

    const [free, used] = screen.getAllByRole("listitem");
    expect(free).toHaveTextContent("No answer");
    expect(free).not.toHaveTextContent(text);
    expect(used).toHaveTextContent("Quote sent");
    expect(used).toHaveTextContent(text);
  });

  it("can be changed, but deleted only when no open follow-up uses them", () => {
    openCard();

    expect(buttonNames()).toEqual([
      "Add a reason",
      "Change: No answer",
      "Delete: No answer",
      "Change: Quote sent",
    ]);
  });

  it("are only shown to a person who may not manage them", () => {
    openCard({ canManage: false });

    expect(screen.getByText("No answer")).toBeVisible();
    expect(screen.getByText("Quote sent")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("show a name that looks like HTML as text", () => {
    openCard({ reasons: [{ ...FREE, name: "<b>Bold</b>" }] });

    expect(screen.getByText("<b>Bold</b>")).toBeVisible();
  });
});

describe("an empty list of reasons", () => {
  it("offers a manager to add one or the four usual ones", () => {
    openCard({ reasons: [] });

    expect(screen.getByText("No reasons yet.")).toBeVisible();
    expect(screen.queryByRole("list")).toBeNull();
    expect(new Set(buttonNames())).toEqual(
      new Set(["Add a reason", "Add the four usual ones"]),
    );
  });

  it("offers nothing to other people", () => {
    openCard({ reasons: [], canManage: false });

    expect(screen.getByText("No reasons yet.")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    [
      "en",
      "Add the four usual ones",
      ["Quote sent", "No answer", "Asked to call later", "Decision pending"],
      "Reasons added",
    ],
    [
      "pl",
      "Dodaj cztery typowe",
      [
        "Wysłana oferta",
        "Brak odpowiedzi",
        "Prośba o telefon później",
        "Czekamy na decyzję",
      ],
      "Powody dodane",
    ],
  ] as const)(
    "gets the usual ones in the language of the page: %s",
    async (locale, press, names, text) => {
      const user = openCard({ locale, reasons: [] });

      await user.click(button(press));

      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(commands.addReasons.mock.calls).toEqual([[{ names }]]);
      expect(toast.success.mock.calls).toEqual([[text]]);
    },
  );

  it("gets the usual ones once", async () => {
    const answer = answerLater(commands.addReasons);
    const user = openCard({ reasons: [] });

    await user.dblClick(button("Add the four usual ones"));

    expect(commands.addReasons).toHaveBeenCalledTimes(1);
    await answer({ success: true, data: { added: 4 } });
  });

  it("stays as it is when the usual ones are refused", async () => {
    commands.addReasons.mockResolvedValue({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    const user = openCard({ reasons: [] });

    await user.click(button("Add the four usual ones"));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([["You do not have permission"]]),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(button("Add the four usual ones")).toBeVisible();
  });

  it("gets the usual ones with the confirmation of service mode", async () => {
    const user = openCard({ reasons: [], serviceMode: true });

    await user.click(button("Add the four usual ones"));
    await answerQuestion("Service mode", "Cancel");
    expect(commands.addReasons).not.toHaveBeenCalled();
    await user.click(button("Add the four usual ones"));
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.addReasons).toHaveBeenCalledTimes(1));
    expect(commands.addReasons.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});

describe("adding and changing a reason", () => {
  it.each([
    ["Add a reason", "New reason"],
    ["Change: Quote sent", "Change the reason"],
  ])("shows no problem before it is saved: %s", async (press, title) => {
    const { name } = await openReason(press, title);

    expect(name).not.toHaveAccessibleDescription();
    expect(name).not.toHaveAttribute("aria-invalid", "true");
  });

  it("sends the name of a new reason", async () => {
    const { user, name, save } = await openReason("Add a reason", "New reason");
    expect(name).toHaveValue("");
    expect(name).toBeRequired();
    await user.type(name, "In holidays");

    await user.click(save);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.saveReason.mock.calls).toEqual([
      [{ id: undefined, name: "In holidays" }],
    ]);
    expect(toast.success.mock.calls).toEqual([["Reason saved"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("sends the id of a reason with its new name", async () => {
    const { user, name } = await openReason(
      "Change: Quote sent",
      "Change the reason",
    );
    expect(name).toHaveValue("Quote sent");

    await user.clear(name);
    await user.type(name, "Offer sent{Enter}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.saveReason.mock.calls).toEqual([
      [{ id: "0190a000-0000-7000-8000-0000000000a1", name: "Offer sent" }],
    ]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an empty text", ""],
    ["spaces", "   "],
    ["61 characters", "x".repeat(61)],
  ])("does not send a name that is %s", async (_, text) => {
    const { user, name, save } = await openReason("Add a reason", "New reason");
    await user.click(name);
    await user.paste(text);

    await user.click(save);

    await waitFor(() =>
      expect(name).toHaveAccessibleDescription(
        "Enter a name of up to 60 characters",
      ),
    );
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveFocus();
    expect(commands.saveReason).not.toHaveBeenCalled();
  });

  it("sends a name of 60 characters", async () => {
    const { user, name, save } = await openReason("Add a reason", "New reason");
    await user.click(name);
    await user.paste("x".repeat(60));

    await user.click(save);

    await waitFor(() => expect(commands.saveReason).toHaveBeenCalledTimes(1));
    expect(commands.saveReason.mock.calls[0]?.[0]).toMatchObject({
      name: "x".repeat(60),
    });
  });

  it("is sent with the confirmation of service mode", async () => {
    const user = openCard({ serviceMode: true });
    await user.click(button("Add a reason"));
    await user.type(await screen.findByRole("textbox"), "In holidays{Enter}");
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.saveReason).toHaveBeenCalledTimes(1));
    expect(commands.saveReason.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });

  it("keeps the dialog and the name when the name is taken", async () => {
    commands.saveReason.mockResolvedValue({
      success: false,
      code: "contacts.reason-name-taken",
      error: "A reason with this name already exists",
    });
    const { user, name, save } = await openReason("Add a reason", "New reason");
    await user.type(name, "Quote sent");

    await user.click(save);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["A reason with this name already exists"],
      ]),
    );
    expect(name).toBeInTheDocument();
    expect(name).toHaveValue("Quote sent");
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("sends the name once", async () => {
    const answer = answerLater(commands.saveReason);
    const { user, name, save } = await openReason("Add a reason", "New reason");
    await user.type(name, "In holidays");

    await user.dblClick(save);
    await user.type(name, "{Enter}");

    expect(commands.saveReason).toHaveBeenCalledTimes(1);
    await answer({ success: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("sends nothing after a cancel, and gives the focus back", async () => {
    const { user, dialog, name } = await openReason(
      "Change: Quote sent",
      "Change the reason",
    );
    await user.type(name, "x");

    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(button("Change: Quote sent")).toHaveFocus());
    expect(commands.saveReason).not.toHaveBeenCalled();
  });
});

describe("deleting a reason", () => {
  const QUESTION = "Delete the reason No answer?";

  it("asks first, and then sends the reason", async () => {
    const user = openCard();

    await user.click(button("Delete: No answer"));
    await findQuestion(QUESTION);
    expect(commands.deleteReason).not.toHaveBeenCalled();
    await answerQuestion(QUESTION, "Delete");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.deleteReason.mock.calls).toEqual([
      [{ id: "0190a000-0000-7000-8000-0000000000a2" }],
    ]);
    expect(toast.success.mock.calls).toEqual([["Reason deleted"]]);
  });

  it("sends nothing after a cancel", async () => {
    const user = openCard();

    await user.click(button("Delete: No answer"));
    await answerQuestion(QUESTION, "Cancel");

    expect(commands.deleteReason).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("tells when a follow-up took the reason in the meantime", async () => {
    commands.deleteReason.mockResolvedValue({
      success: false,
      code: "contacts.reason-in-use",
      error: "This reason is used. Change it in the follow-ups first.",
    });
    const user = openCard();

    await user.click(button("Delete: No answer"));
    await answerQuestion(QUESTION, "Delete");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["This reason is used. Change it in the follow-ups first."],
      ]),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("is sent with the confirmation of service mode", async () => {
    const user = openCard({ serviceMode: true });

    await user.click(button("Delete: No answer"));
    await answerQuestion(QUESTION, "Delete");
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.deleteReason).toHaveBeenCalledTimes(1));
    expect(commands.deleteReason.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
