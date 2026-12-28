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

import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import type { TransitionView } from "../../contracts/status-view.types";
import {
  answerServiceMode,
  APPROVE,
  CANCEL,
  choose,
  DISCARD,
  menuButton,
  ORGANIZATION_ID,
  RECORD_ID,
  renderActions,
  RETURN,
} from "./transition-actions-fixture";

const ROUND =
  "0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9";
const NEXT_ROUND =
  "f9e8d7c6b5a4938271605f4e3d2c1b0af9e8d7c6b5a4938271605f4e3d2c1b0a";

const LAST: TransitionView = {
  ...APPROVE,
  approval: { given: 1, needed: 2, round: ROUND },
};

const SINGLE: TransitionView = {
  ...APPROVE,
  approval: { given: 0, needed: 1, round: ROUND },
};

const APPROVE_INPUT = {
  recordId: RECORD_ID,
  transition: "approve",
  from: "submitted",
  round: ROUND,
};

const SUMMARY = (
  <dl>
    <dt>Server</dt>
    <dd>Amount: 12,000</dd>
  </dl>
);

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

async function openedDialog(name: string) {
  return within(await screen.findByRole("dialog", { name }));
}

describe("an approval on a page that gives a summary", () => {
  it.each([
    ["Approve (1 of 2)", LAST],
    ["Approve", SINGLE],
  ])(
    "asks first and shows the summary before it sends %s",
    async (item, transition) => {
      const { user, action } = renderActions({
        transitions: [transition],
        summary: SUMMARY,
      });

      await choose(user, item);
      const dialog = await openedDialog(item);

      expect(dialog.getByText("Server")).toBeVisible();
      expect(dialog.getByText("Amount: 12,000")).toBeVisible();
      expect(dialog.queryByRole("textbox")).toBeNull();
      expect(action).not.toHaveBeenCalled();

      await user.click(dialog.getByRole("button", { name: "Approve" }));

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(action.mock.calls).toStrictEqual([[APPROVE_INPUT]]);
    },
  );

  it("asks first and shows a summary that is a list of elements", async () => {
    const { user, action } = renderActions({
      transitions: [LAST],
      summary: [<p key="a">Amount: 1,200</p>],
    });

    await choose(user, "Approve (1 of 2)");
    const dialog = await openedDialog("Approve (1 of 2)");

    expect(dialog.getByText("Amount: 1,200")).toBeVisible();
    expect(action).not.toHaveBeenCalled();

    await user.click(dialog.getByRole("button", { name: "Approve" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(action.mock.calls).toStrictEqual([[APPROVE_INPUT]]);
  });

  it("sends nothing when the person goes back", async () => {
    const { user, action } = renderActions({
      transitions: [LAST],
      summary: SUMMARY,
    });
    await choose(user, "Approve (1 of 2)");
    const dialog = await openedDialog("Approve (1 of 2)");

    await user.click(dialog.getByRole("button", { name: "Go back" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(action).not.toHaveBeenCalled();
    await expectFocusToSettleOn(() => menuButton());
  });

  it("shows the summary above the field of the reason", async () => {
    const { user } = renderActions({
      transitions: [{ ...LAST, reason: "optional" }],
      summary: SUMMARY,
    });
    await choose(user, "Approve (1 of 2)");
    const dialog = await openedDialog("Approve (1 of 2)");

    const position = dialog
      .getByText("Amount: 12,000")
      .compareDocumentPosition(dialog.getByRole("textbox", { name: "Reason" }));

    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBe(4);
  });

  it("keeps the summary and the round of the moment when the dialog was opened", async () => {
    const { user, action, showChanged } = renderActions({
      transitions: [LAST],
      summary: SUMMARY,
    });
    await choose(user, "Approve (1 of 2)");
    await openedDialog("Approve (1 of 2)");

    showChanged(
      [{ ...APPROVE, approval: { given: 0, needed: 2, round: NEXT_ROUND } }],
      <p>Amount: 13,000</p>,
    );
    const dialog = await openedDialog("Approve (1 of 2)");

    expect(dialog.getByText("Amount: 12,000")).toBeVisible();
    expect(dialog.queryByText("Amount: 13,000")).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(action.mock.calls).toStrictEqual([[APPROVE_INPUT]]),
    );
  });

  it("asks for the service mode after the summary", async () => {
    const { user, action } = renderActions({
      serviceMode: true,
      transitions: [LAST],
      summary: SUMMARY,
    });
    await choose(user, "Approve (1 of 2)");
    const dialog = await openedDialog("Approve (1 of 2)");
    await user.click(dialog.getByRole("button", { name: "Approve" }));

    await answerServiceMode(user, "Change");

    await waitFor(() =>
      expect(action.mock.calls).toStrictEqual([
        [
          APPROVE_INPUT,
          { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
        ],
      ]),
    );
  });
});

describe("a transition without approvals on the same page", () => {
  it.each([
    ["Cancel request", CANCEL],
    ["Return to author", RETURN],
    ["Discard", DISCARD],
  ])("has the dialog of %s without the summary", async (item, transition) => {
    const { user } = renderActions({
      transitions: [transition],
      summary: SUMMARY,
    });

    await choose(user, item);
    const dialog = await openedDialog(item);

    expect(dialog.queryByText("Amount: 12,000")).toBeNull();
  });

  it("is still sent at once when it needs no dialog", async () => {
    const { user, action } = renderActions({
      transitions: [APPROVE],
      summary: SUMMARY,
    });

    await choose(user, "Approve");

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("an approval on a page without a summary", () => {
  it.each([
    ["undefined", undefined],
    ["null", null],
    ["false", false],
    ["true", true],
    ["an empty text", ""],
    ["an empty list", []],
  ])("is sent at once, also when the summary is %s", async (_name, summary) => {
    const { user, action } = renderActions({ transitions: [LAST], summary });

    await choose(user, "Approve (1 of 2)");

    await waitFor(() =>
      expect(action.mock.calls).toStrictEqual([[APPROVE_INPUT]]),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
