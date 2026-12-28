import { act, screen, waitFor } from "@testing-library/react";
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
import type { TransitionView } from "../../contracts/status-view.types";
import type { StatusTransition } from "../../contracts/transition.schemas";
import type { TransitionFormProps } from "../transition-actions";
import {
  answerServiceMode,
  APPROVE,
  menuButton,
  ORGANIZATION_ID,
  refusal,
  renderActions,
} from "./transition-actions-fixture";
import {
  confirm,
  control,
  expectError,
  openPayment,
  PAY_INPUT,
} from "./transition-fields-fixture";

const CUSTOM: TransitionView = {
  name: "mark-paid",
  to: "paid",
  label: "Mark as paid",
  reason: null,
  destructive: false,
  customForm: true,
};

const LINES = { lines: [{ account: "A1", amount: 12 }] };

function PaymentFields({ values, onChange, disabled }: TransitionFormProps) {
  return (
    <div>
      <output aria-label="Values">{JSON.stringify(values)}</output>
      <button type="button" disabled={disabled} onClick={() => onChange(LINES)}>
        Add a line
      </button>
      <button type="button" disabled={disabled} onClick={() => onChange({})}>
        Remove the lines
      </button>
    </div>
  );
}

function renderPayment(options: Parameters<typeof renderActions>[0] = {}) {
  return renderActions({
    status: "approved",
    transitions: [CUSTOM],
    forms: { "mark-paid": PaymentFields },
    ...options,
  });
}

async function untilClosed(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the form of a project", () => {
  it("is in the dialog, starts without values and gets back what it gives", async () => {
    const { user, action } = renderPayment();

    const dialog = await openPayment(user);
    expect(action).not.toHaveBeenCalled();
    expect(control(dialog, "Values")).toHaveTextContent(/^\{\}$/);
    await user.click(dialog.getByRole("button", { name: "Add a line" }));

    expect(control(dialog, "Values")).toHaveTextContent(
      '{"lines":[{"account":"A1","amount":12}]}',
    );
    await confirm(user, dialog);
    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [
        {
          ...PAY_INPUT,
          values: { lines: [{ account: "A1", amount: 12 }] },
        },
      ],
    ]);
  });

  it("replaces all values each time and does not merge them", async () => {
    const { user, action } = renderPayment();
    const dialog = await openPayment(user);

    await user.click(dialog.getByRole("button", { name: "Add a line" }));
    await user.click(dialog.getByRole("button", { name: "Remove the lines" }));
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([[{ ...PAY_INPUT, values: {} }]]);
  });

  it("is disabled only while the change is saved", async () => {
    const { user, action } = renderPayment();
    const answer = Promise.withResolvers<OperationResult<StatusTransition>>();
    action.mockReturnValueOnce(answer.promise);
    const dialog = await openPayment(user);
    const add = dialog.getByRole("button", { name: "Add a line" });
    expect(add).toBeEnabled();
    await user.click(add);

    await confirm(user, dialog);
    await waitFor(() => expect(add).toBeDisabled());
    await act(async () =>
      answer.resolve(
        refusal("workflows.input-invalid", "Check the entered data"),
      ),
    );

    await waitFor(() => expect(add).toBeEnabled());
    expect(toast.error.mock.calls).toEqual([["Check the entered data"]]);
    expect(control(dialog, "Values")).toHaveTextContent(
      '{"lines":[{"account":"A1","amount":12}]}',
    );
    await confirm(user, dialog);
    await untilClosed();
    expect(action.mock.calls[1]?.[0]).toStrictEqual({
      ...PAY_INPUT,
      values: { lines: [{ account: "A1", amount: 12 }] },
    });
  });

  it("has the reason of the transition in the same dialog", async () => {
    const { user, action } = renderPayment({
      transitions: [{ ...CUSTOM, reason: "required" }],
    });
    const dialog = await openPayment(user);
    await user.click(dialog.getByRole("button", { name: "Add a line" }));

    await confirm(user, dialog);
    await expectError(control(dialog, "Reason"), "Enter a reason");
    expect(action).not.toHaveBeenCalled();
    await user.type(control(dialog, "Reason"), "Paid early");
    await confirm(user, dialog);

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [
        {
          ...PAY_INPUT,
          reason: "Paid early",
          values: { lines: [{ account: "A1", amount: 12 }] },
        },
      ],
    ]);
  });

  it("is confirmed in service mode after the form", async () => {
    const { user, action } = renderPayment({ serviceMode: true });
    const dialog = await openPayment(user);
    await user.click(dialog.getByRole("button", { name: "Add a line" }));

    await confirm(user, dialog);
    await answerServiceMode(user, "Change");

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [
        {
          ...PAY_INPUT,
          values: { lines: [{ account: "A1", amount: 12 }] },
        },
        { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
      ],
    ]);
  });
});

describe("a transition whose form was forgotten", () => {
  const MESSAGE = "TransitionActions needs a form for mark-paid";

  it.each(["test", "development"])("throws in %s", (environment) => {
    vi.stubEnv("NODE_ENV", environment);

    expect(() => renderPayment({ forms: undefined })).toThrow(MESSAGE);
    expect(() => renderPayment({ forms: { approve: PaymentFields } })).toThrow(
      MESSAGE,
    );
  });

  it("does not take an inherited property for a form", () => {
    expect(() =>
      renderPayment({
        transitions: [{ ...CUSTOM, name: "constructor" }],
        forms: {},
      }),
    ).toThrow("TransitionActions needs a form for constructor");
  });

  it.each([
    ["no forms", undefined],
    ["the form of another transition", { approve: PaymentFields }],
  ])(
    "is not offered in production with %s, and the others still are",
    async (_what, forms) => {
      vi.stubEnv("NODE_ENV", "production");
      const { user, action } = renderPayment({
        transitions: [CUSTOM, APPROVE],
        forms,
      });

      await user.click(menuButton());

      expect(
        (await screen.findAllByRole("menuitem")).map(
          (item) => item.textContent,
        ),
      ).toEqual(["Approve"]);
      expect(action).not.toHaveBeenCalled();
      expect(console.error).not.toHaveBeenCalled();
    },
  );

  it("leaves no empty menu in production when it is the only one", () => {
    vi.stubEnv("NODE_ENV", "production");

    renderPayment({ forms: undefined });

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("is offered in production when its form is there", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { user } = renderPayment();

    const dialog = await openPayment(user);

    expect(control(dialog, "Values")).toBeInTheDocument();
  });
});

describe("a page without custom forms", () => {
  it("does not need forms", () => {
    renderPayment({ transitions: [APPROVE], forms: undefined });

    expect(menuButton()).toBeEnabled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
