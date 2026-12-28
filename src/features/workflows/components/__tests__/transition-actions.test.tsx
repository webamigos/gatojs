import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from "vitest";

const { refresh, toast } = vi.hoisted(() => ({
  refresh: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("server-only", () => {
  throw new Error("the menu reached server-only code");
});
vi.mock("@/shared/lib/prisma", () => {
  throw new Error("the menu reached the database");
});

import { useState, type ComponentProps } from "react";
import { useRowFocus } from "@/shared/hooks/use-row-focus";
import type { OperationResult } from "@/shared/types/common";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";
import type { transitionRequestCommand } from "../../__tests__/requests-command-fixture";
import type { StatusTransition } from "../../contracts/transition.schemas";
import { TransitionActions } from "../transition-actions";
import {
  answerServiceMode,
  APPROVE,
  CANCEL,
  choose,
  isOff,
  menuButton,
  openDialog,
  ORGANIZATION_ID,
  RECORD_ID,
  renderActions,
  SUCCESS,
} from "./transition-actions-fixture";
import { workflowMessages } from "./workflow-messages";

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

describe("the menu of transitions", () => {
  it("is not there without transitions", () => {
    const { container } = renderActions({ transitions: [] });

    expect(container).toBeEmptyDOMElement();
  });

  it("has one item for each transition, in the given order", async () => {
    const { user } = renderActions();

    await user.click(menuButton());

    expect(
      (await screen.findAllByRole("menuitem")).map((item) => item.textContent),
    ).toEqual(["Approve", "Cancel request", "Return to author", "Discard"]);
  });

  it("marks only the destructive transitions", async () => {
    const { user } = renderActions();

    await user.click(menuButton());

    expect(
      (await screen.findAllByRole("menuitem")).map((item) => [
        item.textContent,
        item.dataset.variant,
      ]),
    ).toEqual([
      ["Approve", "default"],
      ["Cancel request", "destructive"],
      ["Return to author", "default"],
      ["Discard", "destructive"],
    ]);
  });

  it("has a visible border on its button", () => {
    renderActions();

    expect(menuButton()).toHaveClass("border", "border-input");
    expect(menuButton()).not.toHaveClass("border-transparent");
  });

  it("takes the command of a project", () => {
    type Props = ComponentProps<typeof TransitionActions>;
    expectTypeOf<typeof transitionRequestCommand>().toExtend<Props["action"]>();
  });

  it("gives the change to a listener, which can also ignore it", () => {
    type Listener = NonNullable<
      ComponentProps<typeof TransitionActions>["onChanged"]
    >;
    expectTypeOf<Parameters<Listener>>().toEqualTypeOf<
      [change: { from: string; to: string }]
    >();
    expectTypeOf<() => void>().toExtend<Listener>();
  });
});

describe("a transition without a dialog", () => {
  it.each([
    ["en", "Change status", "Status changed"],
    ["pl", "Zmień status", "Status zmieniony"],
  ] as const)(
    "sends the shown status, says it changed and refreshes in %s",
    async (locale, menu, changed) => {
      const { user, action, onChanged } = renderActions({ locale });

      await choose(user, "Approve", menu);

      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(action.mock.calls).toStrictEqual([
        [{ recordId: RECORD_ID, transition: "approve", from: "submitted" }],
      ]);
      expect(toast.success.mock.calls).toEqual([[changed]]);
      expect(toast.error).not.toHaveBeenCalled();
      expect(onChanged).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  it("needs nobody who listens to the change", async () => {
    const { user, action } = renderActions({ listens: false });

    await choose(user, "Approve");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.success.mock.calls).toEqual([["Status changed"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("sends the new status after the page was refreshed", async () => {
    const { user, action, showStatus } = renderActions();
    showStatus("approved");

    await choose(user, "Approve");

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0]?.[0]).toMatchObject({ from: "approved" });
  });
});

describe("a success without the change in the answer", () => {
  it.each([
    ["en", "Change status", "Status changed"],
    ["pl", "Zmień status", "Status zmieniony"],
  ] as const)(
    "is a changed status in %s, and the menu can be used again",
    async (locale, menu, changed) => {
      const { user, action, onChanged } = renderActions({ locale });
      action.mockResolvedValueOnce({ success: true });

      await choose(user, "Approve", menu);

      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(toast.success.mock.calls).toEqual([[changed]]);
      expect(toast.error).not.toHaveBeenCalled();
      expect(onChanged.mock.calls).toStrictEqual([
        [{ from: "submitted", to: "approved" }],
      ]);
      await waitFor(() => expect(isOff(menuButton(menu))).toBe(false));

      await choose(user, "Approve", menu);
      await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    },
  );

  it("needs nobody who listens to the change", async () => {
    const { user, action } = renderActions({ listens: false });
    action.mockResolvedValue({ success: true });

    await choose(user, "Approve");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(toast.success.mock.calls).toEqual([["Status changed"]]);
  });

  it("closes the dialog and gives the asked change when the page moved on behind it", async () => {
    const { user, action, onChanged, showStatus } = renderActions();
    action.mockResolvedValue({ success: true });
    const dialog = await openDialog(user, "Return to author");
    showStatus("approved");

    await user.click(dialog.getByRole("button", { name: "Return to author" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast.success.mock.calls).toEqual([["Status changed"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(onChanged.mock.calls).toStrictEqual([
      [{ from: "submitted", to: "draft" }],
    ]);
    await expectFocusToSettleOn(() => menuButton());
  });
});

describe("a transition that fails", () => {
  it("shows the text of the answer and refreshes once", async () => {
    const { user, action, onChanged } = renderActions();
    action.mockResolvedValue({
      success: false,
      code: "workflows.status-changed",
      error: "The status has changed in the meantime. Check it and try again",
    });

    await choose(user, "Approve");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(toast.error.mock.calls).toEqual([
      ["The status has changed in the meantime. Check it and try again"],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    expect(isOff(menuButton())).toBe(false);
  });

  it("shows a general text when the answer has none", async () => {
    const { user, action } = renderActions();
    action.mockResolvedValue({ success: false });

    await choose(user, "Approve");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Something went wrong. Please try again."],
      ]),
    );
  });

  it.each([
    ["en", "Change status", "Connection error. Please try again."],
    ["pl", "Zmień status", "Wystąpił błąd połączenia. Spróbuj ponownie."],
  ] as const)(
    "can be repeated after a lost connection in %s",
    async (locale, menu, message) => {
      const { user, action, onChanged } = renderActions({ locale });
      action.mockRejectedValueOnce(new TypeError("Failed to fetch"));

      await choose(user, "Approve", menu);
      await waitFor(() => expect(toast.error.mock.calls).toEqual([[message]]));
      expect(toast.success).not.toHaveBeenCalled();
      expect(onChanged).not.toHaveBeenCalled();
      await waitFor(() => expect(isOff(menuButton(menu))).toBe(false));

      await choose(user, "Approve", menu);
      await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
      expect(action).toHaveBeenCalledTimes(2);
    },
  );
});

describe("a transition that is running", () => {
  it("runs once for a double click, and turns the menu off until it ends", async () => {
    const { user, action } = renderActions();
    const answer = Promise.withResolvers<OperationResult<StatusTransition>>();
    action.mockReturnValue(answer.promise);
    await user.click(menuButton());
    const item = await screen.findByRole("menuitem", { name: "Approve" });

    fireEvent.click(item);
    fireEvent.click(item);

    await waitFor(() => expect(isOff(menuButton())).toBe(true));
    await user.click(menuButton());
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(action).toHaveBeenCalledTimes(1);

    await act(async () => answer.resolve(SUCCESS));

    await waitFor(() => expect(isOff(menuButton())).toBe(false));
    expect(action).toHaveBeenCalledTimes(1);
    await expectFocusToSettleOn(() => menuButton());
  });
});

describe("two activations before the page can react", () => {
  it("run the transition once", async () => {
    const { user, action } = renderActions();
    const answer = Promise.withResolvers<OperationResult<StatusTransition>>();
    action.mockReturnValue(answer.promise);
    await user.click(menuButton());
    const item = await screen.findByRole("menuitem", { name: "Approve" });

    await act(async () => {
      item.click();
      item.click();
    });
    await act(async () => answer.resolve(SUCCESS));

    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

const FIRST_ID = "01a27925-0900-7000-8000-000000000011";
const LEAVING_ID = "01a27925-0900-7000-8000-000000000012";
const NEXT_ID = "01a27925-0900-7000-8000-000000000013";

function WaitingRequests() {
  const [ids, setIds] = useState([FIRST_ID, LEAVING_ID, NEXT_ID]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);
  return (
    <div ref={regionRef} tabIndex={-1}>
      {ids.map((id) => (
        <section key={id} aria-label={id}>
          <TransitionActions
            action={async () => SUCCESS}
            recordId={id}
            status="submitted"
            transitions={[APPROVE]}
            onChanged={() => {
              rowMayLeave(id, "menu");
              setIds((shown) => shown.filter((other) => other !== id));
            }}
          />
        </section>
      ))}
    </div>
  );
}

function menuOf(id: string): HTMLElement {
  return within(screen.getByRole("region", { name: id })).getByRole("button", {
    name: "Change status",
  });
}

describe("the menu in a list that loses the changed record", () => {
  it("gets the focus of the record that left", async () => {
    const user = userEvent.setup();
    render(
      <TestIntlProvider locale="en" messages={workflowMessages.en}>
        <WaitingRequests />
      </TestIntlProvider>,
    );

    await user.click(menuOf(LEAVING_ID));
    await user.click(await screen.findByRole("menuitem", { name: "Approve" }));

    await waitFor(() =>
      expect(screen.queryByRole("region", { name: LEAVING_ID })).toBeNull(),
    );
    await expectFocusToSettleOn(() => menuOf(NEXT_ID));
  });
});

describe("a transition in service mode", () => {
  it("waits for the confirmation and passes it on", async () => {
    const { user, action } = renderActions({ serviceMode: true });

    await choose(user, "Approve");
    await screen.findByRole("alertdialog", { name: "Service mode" });
    expect(action).not.toHaveBeenCalled();
    await answerServiceMode(user, "Change");

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(action.mock.calls).toStrictEqual([
      [
        { recordId: RECORD_ID, transition: "approve", from: "submitted" },
        { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
      ],
    ]);
  });

  it("does nothing after Cancel, and the menu can be used again", async () => {
    const { user, action, onChanged } = renderActions({ serviceMode: true });

    await choose(user, "Approve");
    await answerServiceMode(user, "Cancel");

    await expectFocusToSettleOn(() => menuButton());
    expect(isOff(menuButton())).toBe(false);
    expect(action).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("the menu with a keyboard", () => {
  it("opens with Enter, moves with the arrows and runs the chosen transition", async () => {
    const { user, action } = renderActions({ transitions: [CANCEL, APPROVE] });

    await user.tab();
    expect(menuButton()).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(
        screen.getByRole("menuitem", { name: "Cancel request" }),
      ).toHaveFocus(),
    );
    await user.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(screen.getByRole("menuitem", { name: "Approve" })).toHaveFocus(),
    );
    await user.keyboard("{Enter}");

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0]?.[0]).toMatchObject({ transition: "approve" });
  });

  it("closes with Escape and gives the focus back", async () => {
    const { user, action } = renderActions();

    await user.tab();
    await user.keyboard("{Enter}");
    await screen.findByRole("menu");
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await expectFocusToSettleOn(() => menuButton());
    expect(action).not.toHaveBeenCalled();
  });
});
