import { act, fireEvent, screen, waitFor } from "@testing-library/react";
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
import { focusLikeABrowser } from "@/test/browser-focus";
import { finishAnimationsAfter } from "@/test/slow-animations";
import type { TransitionView } from "../../contracts/status-view.types";
import type { StatusTransition } from "../../contracts/transition.schemas";
import {
  CANCEL,
  DISCARD,
  isOff,
  openDialog,
  RECORD_ID,
  refusal,
  renderActions,
} from "./transition-actions-fixture";
import {
  confirm,
  control,
  expectError,
  fillPayment,
  MARK_PAID,
  METHOD,
  NOTE,
  openPayment,
  PAID_ON,
  PAY_INPUT,
  pick,
  shownChoice,
  withFields,
  type Dialog,
  type User,
} from "./transition-fields-fixture";

const SENT: NonNullable<TransitionView["fields"]>[number] = {
  name: "sent",
  label: "Invoice sent",
  kind: "checkbox",
  required: true,
};

const CODE: NonNullable<TransitionView["fields"]>[number] = {
  name: "code",
  label: "Code",
  kind: "text",
  required: false,
};

const A_WHILE_MS = 50;

const MENU_FADES_OUT_MS = 300;

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

function renderPayment(...transitions: TransitionView[]) {
  return renderActions({ status: "approved", transitions });
}

async function afterAWhile(): Promise<void> {
  await act(
    () => new Promise<void>((resolve) => setTimeout(resolve, A_WHILE_MS)),
  );
}

async function untilClosed(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

function backdrop(): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    '[data-slot="dialog-overlay"]',
  );
  if (element === null) {
    throw new Error("the dialog has no backdrop");
  }
  return element;
}

describe("the second click of a double click on the menu", () => {
  it.each([
    [
      "with a checkbox and an optional field",
      withFields(SENT, NOTE),
      { ...PAY_INPUT, values: { sent: false } },
    ],
    [
      "that is destructive and has no reason",
      DISCARD,
      { recordId: RECORD_ID, transition: "discard", from: "approved" },
    ],
    [
      "with an optional reason",
      { ...DISCARD, reason: "optional" },
      { recordId: RECORD_ID, transition: "discard", from: "approved" },
    ],
  ] satisfies [string, TransitionView, object][])(
    "does not confirm a transition %s, and a new click does",
    async (_what, transition, sent) => {
      const { user, action } = renderPayment(transition);
      const dialog = await openDialog(user, transition.label);
      const button = dialog.getByRole("button", { name: transition.label });

      fireEvent.click(button, { detail: 2 });
      await afterAWhile();

      expect(action).not.toHaveBeenCalled();
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      fireEvent.click(button, { detail: 1 });
      await untilClosed();
      expect(action.mock.calls).toStrictEqual([[sent]]);
    },
  );

  it("shows no error at the required fields either", async () => {
    const { user } = renderPayment(MARK_PAID);
    const dialog = await openPayment(user);

    fireEvent.click(dialog.getByRole("button", { name: "Mark as paid" }), {
      detail: 2,
    });
    await afterAWhile();

    expect(dialog.queryByText("This field is required")).toBeNull();
  });
});

describe("a fast double click on the menu", () => {
  let endAnimations: () => void;

  beforeEach(() => {
    endAnimations = finishAnimationsAfter(MENU_FADES_OUT_MS);
  });

  afterEach(() => {
    endAnimations();
  });

  // WHY: a closing menu gives the focus back to its button when nothing has it, so the second
  // press has to come before the end of the animation, and the check after it.
  it.each([
    ["with only a reason", CANCEL, "Reason"],
    ["with fields", MARK_PAID, "Payment date"],
  ] satisfies [string, TransitionView, string][])(
    "leaves the focus in the dialog of a transition %s, and the menu closed",
    async (_what, transition, firstField) => {
      const { user, action } = renderPayment(transition);
      const dialog = await openDialog(user, transition.label);
      const field = control(dialog, firstField);
      await waitFor(() => expect(field).toHaveFocus());
      expect(
        document.querySelector('[data-slot="dropdown-menu-content"]'),
      ).not.toBeNull();

      await user.click(backdrop());
      await waitFor(() =>
        expect(
          document.querySelector('[data-slot="dropdown-menu-content"]'),
        ).toBeNull(),
      );
      await afterAWhile();

      expect(field).toHaveFocus();
      await user.keyboard("{Enter}");
      await afterAWhile();
      expect(screen.queryByRole("menu")).toBeNull();
      expect(action).not.toHaveBeenCalled();
    },
  );
});

describe("a click outside of the dialog", () => {
  it("leaves the focus in the field, so the person can go on typing", async () => {
    const { user } = renderPayment(withFields(NOTE, CODE));
    const dialog = await openPayment(user);
    const code = control(dialog, "Code");
    await user.type(code, "A");

    await user.click(backdrop());
    await afterAWhile();
    expect(code).toHaveFocus();

    await user.keyboard("1");
    expect(code).toHaveValue("A1");
  });

  it("keeps the dialog and the values", async () => {
    const { user, action } = renderPayment(MARK_PAID);
    const dialog = await openPayment(user);
    await fillPayment(user, dialog);
    await user.type(control(dialog, "Note"), "ok");

    await user.click(backdrop());
    await afterAWhile();

    expect(
      screen.getByRole("dialog", { name: "Mark as paid" }),
    ).toBeInTheDocument();
    expect(control(dialog, "Payment date")).toHaveValue("03/05/2027");
    expect(shownChoice(dialog, "Method")).toBe("Transfer");
    expect(control(dialog, "Note")).toHaveValue("ok");
    expect(action).not.toHaveBeenCalled();
  });

  it("keeps a reason too", async () => {
    const { user } = renderPayment(CANCEL);
    const dialog = await openDialog(user, "Cancel request");
    await user.type(control(dialog, "Reason"), "Duplicate");

    await user.click(backdrop());
    await afterAWhile();

    expect(control(dialog, "Reason")).toHaveValue("Duplicate");
    expect(screen.getByRole("dialog")).toHaveAttribute("data-open");
  });

  it.each(["Go back", "Escape"])(
    "is not the only way out: %s still closes it",
    async (way) => {
      const { user, action } = renderPayment(MARK_PAID);
      const dialog = await openPayment(user);
      await fillPayment(user, dialog);

      if (way === "Go back") {
        await user.click(dialog.getByRole("button", { name: "Go back" }));
      } else {
        await user.keyboard("{Escape}");
      }

      await untilClosed();
      expect(action).not.toHaveBeenCalled();
    },
  );
});

describe("the fields while the change is saved", () => {
  const ALL = withFields(PAID_ON, METHOD, NOTE, CODE, SENT);

  async function whileSaving(user: User, dialog: Dialog): Promise<void> {
    await fillPayment(user, dialog);
    await user.type(control(dialog, "Note"), "ok");
    await user.type(control(dialog, "Code"), "A1");
    await confirm(user, dialog);
  }

  it("cannot get another value, and can again after a refusal", async () => {
    const { user, action } = renderPayment(ALL);
    const answer = Promise.withResolvers<OperationResult<StatusTransition>>();
    action.mockReturnValueOnce(answer.promise);
    const dialog = await openPayment(user);
    await whileSaving(user, dialog);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));

    for (const label of ["Payment date", "Note", "Code"]) {
      expect(control(dialog, label)).toHaveAttribute("readonly");
    }
    await user.type(control(dialog, "Note"), " changed");
    await user.type(control(dialog, "Code"), "B2");
    await user.click(control(dialog, "Invoice sent"));
    await user.click(control(dialog, "Method"));
    await afterAWhile();
    const card = screen.queryByRole("option", { name: "Card" });
    if (card !== null) {
      await user.click(card);
    }

    expect(control(dialog, "Note")).toHaveValue("ok");
    expect(control(dialog, "Code")).toHaveValue("A1");
    expect(control(dialog, "Invoice sent")).not.toBeChecked();
    expect(shownChoice(dialog, "Method")).toBe("Transfer");

    await act(async () =>
      answer.resolve(
        refusal("workflows.input-invalid", "Check the entered data"),
      ),
    );
    await waitFor(() =>
      expect(isOff(dialog.getByRole("button", { name: "Mark as paid" }))).toBe(
        false,
      ),
    );
    await user.type(control(dialog, "Code"), "B2");
    await user.click(control(dialog, "Invoice sent"));
    await pick(user, dialog, "Method", "Card");
    await confirm(user, dialog);
    await untilClosed();
    expect(action.mock.calls[1]?.[0]).toStrictEqual({
      ...PAY_INPUT,
      values: {
        paidOn: "2027-03-05",
        method: "card",
        note: "ok",
        code: "A1B2",
        sent: true,
      },
    });
  });

  it("are not disabled, so the focus stays in the field that Enter sent", async () => {
    const { user, action } = renderPayment(ALL);
    const answer = Promise.withResolvers<OperationResult<StatusTransition>>();
    action.mockReturnValueOnce(answer.promise);
    const dialog = await openPayment(user);
    await fillPayment(user, dialog);
    const code = control(dialog, "Code");

    await user.type(code, "A1{Enter}");
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await afterAWhile();

    expect(code).toHaveAttribute("readonly");
    expect(code).toHaveFocus();
    for (const label of [
      "Payment date",
      "Method",
      "Note",
      "Code",
      "Invoice sent",
    ]) {
      expect(isOff(control(dialog, label))).toBe(false);
    }
    await act(async () =>
      answer.resolve(
        refusal("workflows.input-invalid", "Check the entered data"),
      ),
    );
    await waitFor(() => expect(code).not.toHaveAttribute("readonly"));
    expect(code).toHaveFocus();
  });

  it.each([
    [
      "alone",
      CANCEL,
      { recordId: RECORD_ID, transition: "cancel", from: "approved" },
    ],
    [
      "next to a field",
      { ...withFields(CODE), reason: "optional" },
      { ...PAY_INPUT, values: {} },
    ],
  ] satisfies [string, TransitionView, object][])(
    "keep the reason that was sent, %s, until a refusal",
    async (_what, transition, sent) => {
      const { user, action } = renderPayment(transition);
      const answer = Promise.withResolvers<OperationResult<StatusTransition>>();
      action.mockReturnValueOnce(answer.promise);
      const dialog = await openDialog(user, transition.label);
      const reason = control(dialog, "Reason");
      await user.type(reason, "Duplicate");
      expect(reason).not.toHaveAttribute("readonly");
      await user.click(dialog.getByRole("button", { name: transition.label }));
      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));

      expect(reason).toHaveAttribute("readonly");
      expect(isOff(reason)).toBe(false);
      await user.type(reason, " changed");
      expect(reason).toHaveValue("Duplicate");
      expect(reason).toHaveFocus();

      await act(async () =>
        answer.resolve(
          refusal("workflows.input-invalid", "Check the entered data"),
        ),
      );
      await waitFor(() => expect(reason).not.toHaveAttribute("readonly"));
      await user.type(reason, " order");
      await user.click(dialog.getByRole("button", { name: transition.label }));
      await untilClosed();
      expect(action.mock.calls).toStrictEqual([
        [{ ...sent, reason: "Duplicate" }],
        [{ ...sent, reason: "Duplicate order" }],
      ]);
    },
  );
});

describe("the year of a date", () => {
  it.each([
    ["0026-03-05", "Enter a date such as 12/31/"],
    ["0202-03-05", "Check this value"],
    ["0999-12-31", "Check this value"],
  ])(
    "before 1000 is a typing mistake and is refused: %s (%s)",
    async (day, message) => {
      const { user, action } = renderPayment(
        withFields({ ...PAID_ON, required: false }),
      );
      const dialog = await openPayment(user);
      const date = control(dialog, "Payment date");

      await user.type(date, day);
      expect(date).toHaveValue(day);
      await confirm(user, dialog);
      await afterAWhile();

      expect(action).not.toHaveBeenCalled();
      await expectError(date, message);
    },
  );

  it("from 1000 on is accepted", async () => {
    const { user, action } = renderPayment(withFields(PAID_ON));
    const dialog = await openPayment(user);

    await user.type(control(dialog, "Payment date"), "1000-01-01");
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...PAY_INPUT, values: { paidOn: "1000-01-01" } }],
    ]);
  });
});
