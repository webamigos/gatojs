import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { refresh, toast } = vi.hoisted(() => ({
  refresh: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast }));

import type { OperationResult } from "@/shared/types/common";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import type { TransitionView } from "../../contracts/status-view.types";
import type { StatusTransition } from "../../contracts/transition.schemas";
import {
  answerServiceMode,
  APPROVE,
  CANCEL,
  choose,
  isOff,
  menuButton,
  ORGANIZATION_ID,
  RECORD_ID,
  refusal,
  renderActions,
} from "./transition-actions-fixture";

const ROUND =
  "0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9";
const NEXT_ROUND =
  "f9e8d7c6b5a4938271605f4e3d2c1b0af9e8d7c6b5a4938271605f4e3d2c1b0a";

const FIRST: TransitionView = {
  ...APPROVE,
  approval: { given: 0, needed: 2, round: ROUND },
};

const LAST: TransitionView = {
  ...APPROVE,
  approval: { given: 1, needed: 2, round: ROUND },
};

const SINGLE: TransitionView = {
  ...APPROVE,
  approval: { given: 0, needed: 1, round: ROUND },
};

const WITH_REASON: TransitionView = { ...LAST, reason: "optional" };

const RECORDED: OperationResult<StatusTransition> = {
  success: true,
  data: {
    workflow: "requests.sample",
    recordId: RECORD_ID,
    statusChangeId: "01a27925-0900-7000-8000-0000000000c1",
    transition: "approve",
    from: "submitted",
    to: "submitted",
  },
};

const APPROVE_INPUT = {
  recordId: RECORD_ID,
  transition: "approve",
  from: "submitted",
};

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

async function openApproval(user: ReturnType<typeof renderActions>["user"]) {
  await choose(user, "Approve (1 of 2)");
  return within(await screen.findByRole("dialog"));
}

describe("the menu item of a transition with approvals", () => {
  it.each([
    ["en", "Change status", "Approve", 0, 2, "Approve (0 of 2)"],
    ["en", "Change status", "Approve", 1, 2, "Approve (1 of 2)"],
    ["en", "Change status", "Approve", 2, 3, "Approve (2 of 3)"],
    ["pl", "Zmień status", "Zatwierdź", 1, 2, "Zatwierdź (1 z 2)"],
  ] as const)(
    "in %s under %s, %s with %i of %i is read and shown as %s",
    async (locale, menu, label, given, needed, text) => {
      const { user } = renderActions({
        locale,
        transitions: [
          { ...APPROVE, label, approval: { given, needed, round: ROUND } },
          CANCEL,
        ],
      });

      await user.click(menuButton(menu));
      const [item, other] = await screen.findAllByRole("menuitem");

      expect(item).toHaveAccessibleName(text);
      expect(item?.textContent).toBe(text);
      expect(other).toHaveAccessibleName("Cancel request");
    },
  );

  it.each([
    ["one approval is enough", SINGLE],
    ["it has no approvals", APPROVE],
  ])("has no count when %s", async (_case, transition) => {
    const { user } = renderActions({ transitions: [transition] });

    await user.click(menuButton());
    const item = await screen.findByRole("menuitem");

    expect(item).toHaveAccessibleName("Approve");
    expect(item.textContent).toBe("Approve");
  });
});

describe("an approval", () => {
  it.each([
    [
      "en",
      "Change status",
      "Approve (0 of 2)",
      "Approval saved. Others still have to approve",
    ],
    [
      "pl",
      "Zmień status",
      "Approve (0 z 2)",
      "Zatwierdzenie zapisane. Muszą zatwierdzić jeszcze inne osoby",
    ],
  ] as const)(
    "that is not the last sends the round and says in %s that others are missing",
    async (locale, menu, item, message) => {
      const { user, action, onChanged } = renderActions({
        locale,
        transitions: [FIRST],
      });
      action.mockResolvedValue(RECORDED);

      await choose(user, item, menu);

      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(action.mock.calls).toStrictEqual([
        [{ ...APPROVE_INPUT, round: ROUND }],
      ]);
      expect(toast.success.mock.calls).toEqual([[message]]);
      expect(toast.error).not.toHaveBeenCalled();
      expect(onChanged.mock.calls).toStrictEqual([
        [{ from: "submitted", to: "submitted" }],
      ]);
    },
  );

  it.each([
    ["en", "Change status", "Approve (1 of 2)", "Status changed"],
    ["pl", "Zmień status", "Approve (1 z 2)", "Status zmieniony"],
  ] as const)(
    "that is the last says in %s that the status changed",
    async (locale, menu, item, message) => {
      const { user, action, onChanged } = renderActions({
        locale,
        transitions: [LAST],
      });

      await choose(user, item, menu);

      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(action.mock.calls).toStrictEqual([
        [{ ...APPROVE_INPUT, round: ROUND }],
      ]);
      expect(toast.success.mock.calls).toEqual([[message]]);
      expect(onChanged.mock.calls).toStrictEqual([
        [{ from: "submitted", to: "approved" }],
      ]);
    },
  );

  it("believes the answer and not the count that the page showed", async () => {
    const { user, action } = renderActions({ transitions: [LAST] });
    action.mockResolvedValue(RECORDED);

    await choose(user, "Approve (1 of 2)");

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([
        ["Approval saved. Others still have to approve"],
      ]),
    );
  });

  it("sends the round also when one is enough", async () => {
    const { user, action } = renderActions({ transitions: [SINGLE] });

    await choose(user, "Approve");

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(action.mock.calls).toStrictEqual([
      [{ ...APPROVE_INPUT, round: ROUND }],
    ]);
    expect(toast.success.mock.calls).toEqual([["Status changed"]]);
  });

  it("sends the round of the refreshed page", async () => {
    const { user, action, showTransitions } = renderActions({
      transitions: [FIRST],
    });
    showTransitions([
      { ...APPROVE, approval: { given: 1, needed: 2, round: NEXT_ROUND } },
    ]);

    await choose(user, "Approve (1 of 2)");

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls).toStrictEqual([
      [{ ...APPROVE_INPUT, round: NEXT_ROUND }],
    ]);
  });

  it("sends the round after the confirmation in service mode", async () => {
    const { user, action } = renderActions({
      serviceMode: true,
      transitions: [LAST],
    });

    await choose(user, "Approve (1 of 2)");
    await answerServiceMode(user, "Change");

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(action.mock.calls).toStrictEqual([
      [
        { ...APPROVE_INPUT, round: ROUND },
        { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
      ],
    ]);
  });
});

describe("the place of the menu after an approval", () => {
  it.each([
    [
      "en",
      "Change status",
      "Approve (0 of 2)",
      "Nothing more to do here right now",
    ],
    [
      "pl",
      "Zmień status",
      "Approve (0 z 2)",
      "Nie masz tu teraz nic więcej do zrobienia",
    ],
  ] as const)(
    "has the focus and does not say in %s that the status cannot change",
    async (locale, menu, item, text) => {
      const { user, action, showNoTransitions } = renderActions({
        locale,
        transitions: [FIRST],
      });
      action.mockResolvedValue(RECORDED);
      refresh.mockImplementationOnce(showNoTransitions);

      await choose(user, item, menu);

      await expectFocusToSettleOn(() => screen.getByText(text));
      expect(document.activeElement?.textContent).toBe(text);
      expect(screen.queryByRole("button")).toBeNull();
    },
  );
});

describe("the dialog of an approval", () => {
  it.each([
    ["en", "Change status", "Approve", "Approve (1 of 2)"],
    ["pl", "Zmień status", "Zatwierdź", "Zatwierdź (1 z 2)"],
  ] as const)(
    "has the progress in its title in %s and a short button",
    async (locale, menu, label, title) => {
      const { user } = renderActions({
        locale,
        transitions: [{ ...WITH_REASON, label }],
      });

      await choose(user, title, menu);

      const dialog = await screen.findByRole("dialog", { name: title });
      expect(within(dialog).getByRole("heading").textContent).toBe(title);
      expect(
        within(dialog).getByRole("button", { name: label }).textContent,
      ).toBe(label);
    },
  );

  it("keeps the progress that the person chose when the page changes behind it", async () => {
    const { user, showTransitions } = renderActions({
      transitions: [WITH_REASON],
    });
    await openApproval(user);

    showTransitions([
      { ...WITH_REASON, approval: { given: 2, needed: 3, round: NEXT_ROUND } },
    ]);

    expect(screen.getByRole("dialog")).toHaveAccessibleName("Approve (1 of 2)");
  });

  it.each([
    ["one approval is enough", { ...SINGLE, reason: "optional" }],
    ["the transition has no approvals", { ...APPROVE, reason: "optional" }],
  ] satisfies [string, TransitionView][])(
    "has only the label in its title when %s",
    async (_case, transition) => {
      const { user } = renderActions({ transitions: [transition] });

      await choose(user, "Approve");

      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveAccessibleName("Approve");
      expect(within(dialog).getByRole("heading").textContent).toBe("Approve");
    },
  );
});

describe("an approval with a dialog", () => {
  it("sends the round together with the reason", async () => {
    const { user, action } = renderActions({ transitions: [WITH_REASON] });
    action.mockResolvedValue(RECORDED);

    const dialog = await openApproval(user);
    await user.type(dialog.getByRole("textbox", { name: /^Reason/ }), "Agreed");
    await user.click(dialog.getByRole("button", { name: /^Approve/ }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(action.mock.calls).toStrictEqual([
      [{ ...APPROVE_INPUT, reason: "Agreed", round: ROUND }],
    ]);
    expect(toast.success.mock.calls).toEqual([
      ["Approval saved. Others still have to approve"],
    ]);
  });

  it("sends the round that the person saw when the page changes behind it", async () => {
    const { user, action, showTransitions } = renderActions({
      transitions: [WITH_REASON],
    });
    const dialog = await openApproval(user);

    showTransitions([
      {
        ...WITH_REASON,
        approval: { given: 0, needed: 2, round: NEXT_ROUND },
      },
    ]);
    await user.click(dialog.getByRole("button", { name: /^Approve/ }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls).toStrictEqual([
      [{ ...APPROVE_INPUT, round: ROUND }],
    ]);
  });
});

describe("an approval that is refused", () => {
  const REFUSALS = [
    [
      "workflows.record-changed",
      "The record has changed in the meantime. Check it and try again",
    ],
    ["workflows.already-approved", "You have already approved this"],
    ["workflows.approval-not-needed", "Your approval is not needed here"],
  ] as const;

  it.each(REFUSALS)(
    "with %s closes the dialog and refreshes the page",
    async (code, message) => {
      const { user, action, onChanged } = renderActions({
        transitions: [WITH_REASON],
      });
      action.mockResolvedValue(refusal(code, message));

      const dialog = await openApproval(user);
      await user.click(dialog.getByRole("button", { name: /^Approve/ }));

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(toast.error.mock.calls).toEqual([[message]]);
      expect(toast.success).not.toHaveBeenCalled();
      expect(onChanged).not.toHaveBeenCalled();
      expect(refresh).toHaveBeenCalledTimes(1);
      await expectFocusToSettleOn(() => menuButton());
    },
  );

  it.each(REFUSALS)(
    "with %s refreshes the page without a dialog too",
    async (code, message) => {
      const { user, action, onChanged } = renderActions({
        transitions: [LAST],
      });
      action.mockResolvedValue(refusal(code, message));

      await choose(user, "Approve (1 of 2)");

      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(toast.error.mock.calls).toEqual([[message]]);
      expect(toast.success).not.toHaveBeenCalled();
      expect(onChanged).not.toHaveBeenCalled();
      await waitFor(() => expect(isOff(menuButton())).toBe(false));
    },
  );
});
