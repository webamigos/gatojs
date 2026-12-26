import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { router, toast } = vi.hoisted(() => ({
  router: { refresh: vi.fn(), push: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast }));

import { RowMayLeaveProvider, useRowFocus } from "@/shared/hooks/use-row-focus";
import type { OperationResult } from "@/shared/types/common";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";
import { slowPages } from "@/test/slow-pages";
import type { TransitionView } from "../../contracts/status-view.types";
import type { StatusTransition } from "../../contracts/transition.schemas";
import { TransitionActions } from "../transition-actions";
import {
  APPROVE,
  CANCEL,
  choose,
  isOff,
  menuButton,
  openDialog,
  RECORD_ID,
  refusal,
  SUCCESS,
} from "./transition-actions-fixture";
import { workflowMessages } from "./workflow-messages";

type Answer = OperationResult<StatusTransition>;

interface Page {
  status: string;
  transitions: TransitionView[];
}

const STATUS_CHANGED = refusal(
  "workflows.status-changed",
  "The status has changed in the meantime. Check it and try again",
);

const SUBMITTED: Page = {
  status: "submitted",
  transitions: [APPROVE, CANCEL],
};
const APPROVED: Page = { status: "approved", transitions: [CANCEL] };
const CLOSED: Page = { status: "cancelled", transitions: [] };

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
  router.refresh.mockReset();
});

function inEnglish(content: ReactNode) {
  return (
    <TestIntlProvider locale="en" messages={workflowMessages.en}>
      {content}
    </TestIntlProvider>
  );
}

function renderSlowly(answer: Answer = SUCCESS) {
  const { Pages, arrive } = slowPages<Page>(router);
  const action = vi.fn(async () => answer);
  render(
    inEnglish(
      <Pages first={SUBMITTED}>
        {({ status, transitions }) => (
          <>
            <button type="button">Elsewhere</button>
            <section aria-label="Request">
              <TransitionActions
                action={action}
                recordId={RECORD_ID}
                status={status}
                transitions={transitions}
              />
            </section>
          </>
        )}
      </Pages>,
    ),
  );
  return { action, arrive, user: userEvent.setup() };
}

async function untilRefreshStarted(): Promise<void> {
  await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
}

function placeOfTheMenu(): HTMLElement {
  const place = screen
    .getByRole("region", { name: "Request" })
    .querySelector<HTMLElement>('[tabindex="-1"]');
  if (place === null) {
    throw new Error("nothing that can take the focus is left of the menu");
  }
  return place;
}

function expectNoMenu(): void {
  expect(screen.queryByRole("button", { name: "Change status" })).toBeNull();
}

describe("the menu while the page is refreshed", () => {
  it.each([
    ["a change", SUCCESS],
    ["a refusal", STATUS_CHANGED],
  ])("is off after %s until the new page is there", async (_what, answer) => {
    const { user, action, arrive } = renderSlowly(answer);

    await choose(user, "Approve");
    await untilRefreshStarted();

    expect(isOff(menuButton())).toBe(true);
    await user.click(menuButton());
    expect(screen.queryByRole("menu")).toBeNull();
    expect(action).toHaveBeenCalledTimes(1);

    await arrive(APPROVED);

    await waitFor(() => expect(isOff(menuButton())).toBe(false));
    await expectFocusToSettleOn(() => menuButton());
  });

  it("is off after a dialog too, and then gets the focus", async () => {
    const { user, arrive } = renderSlowly();
    const dialog = await openDialog(user, "Cancel request");
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );

    await user.click(dialog.getByRole("button", { name: "Cancel request" }));
    await untilRefreshStarted();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(isOff(menuButton())).toBe(true);
    await arrive(APPROVED);
    await expectFocusToSettleOn(() => menuButton());
    expect(isOff(menuButton())).toBe(false);
  });
});

describe("the focus when no transition is left", () => {
  it("stays in the place of the menu after a change", async () => {
    const { user, arrive } = renderSlowly();

    await choose(user, "Approve");
    await untilRefreshStarted();
    await arrive(CLOSED);

    expectNoMenu();
    await expectFocusToSettleOn(placeOfTheMenu);
  });

  it("stays in the place of the menu after a refusal", async () => {
    const { user, arrive } = renderSlowly(STATUS_CHANGED);

    await choose(user, "Approve");
    await untilRefreshStarted();
    await arrive(CLOSED);

    expectNoMenu();
    await expectFocusToSettleOn(placeOfTheMenu);
  });

  it("stays in the place of the menu after a dialog", async () => {
    const { user, arrive } = renderSlowly();
    const dialog = await openDialog(user, "Cancel request");
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );

    await user.click(dialog.getByRole("button", { name: "Cancel request" }));
    await untilRefreshStarted();
    await arrive(CLOSED);

    expectNoMenu();
    await expectFocusToSettleOn(placeOfTheMenu);
  });

  it("is not taken from an element that the person moved to", async () => {
    const { user, arrive } = renderSlowly();

    await choose(user, "Approve");
    await untilRefreshStarted();
    await user.click(screen.getByRole("button", { name: "Elsewhere" }));
    await arrive(CLOSED);

    expectNoMenu();
    await expectFocusToSettleOn(() =>
      screen.getByRole("button", { name: "Elsewhere" }),
    );
  });

  it("is not taken when the menu did not have it", async () => {
    const { arrive } = renderSlowly();

    await act(async () => router.refresh());
    await arrive(CLOSED);

    expectNoMenu();
    await expectFocusToSettleOn(() => document.body);
  });
});

function renderPages(first: TransitionView[]) {
  const action = vi.fn<(input: unknown) => Promise<Answer>>(
    async () => SUCCESS,
  );
  const page = (transitions: TransitionView[], recordId: string) =>
    inEnglish(
      <section aria-label="Request">
        <TransitionActions
          action={action}
          recordId={recordId}
          status="submitted"
          transitions={transitions}
        />
      </section>,
    );
  const { rerender } = render(page(first, RECORD_ID));
  return {
    action,
    show: (transitions: TransitionView[], recordId = RECORD_ID) =>
      rerender(page(transitions, recordId)),
    user: userEvent.setup(),
  };
}

describe("a menu that was not there from the start", () => {
  it("leaves the focus in its place after the last change", async () => {
    const { Pages, arrive } = slowPages<Page>(router);
    const page = (isOffered: boolean) =>
      inEnglish(
        <Pages first={SUBMITTED}>
          {({ status, transitions }) => (
            <section aria-label="Request">
              <TransitionActions
                action={async () => SUCCESS}
                recordId={RECORD_ID}
                status={status}
                transitions={isOffered ? transitions : []}
              />
            </section>
          )}
        </Pages>,
      );
    const { rerender } = render(page(false));
    const user = userEvent.setup();
    expect(
      screen.getByRole("region", { name: "Request" }),
    ).toBeEmptyDOMElement();
    rerender(page(true));

    await choose(user, "Approve");
    await untilRefreshStarted();
    await arrive(CLOSED);

    expectNoMenu();
    await expectFocusToSettleOn(placeOfTheMenu);
  });
});

describe("an open dialog when a refresh leaves no transition", () => {
  it("keeps its text and changes the record it was opened for", async () => {
    const { user, action, show } = renderPages([CANCEL]);
    const dialog = await openDialog(user, "Cancel request");
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );

    show([], "01a27925-0900-7000-8000-000000000002");

    expect(
      screen.queryByRole("button", { name: "Change status", hidden: true }),
    ).toBeNull();
    expect(screen.getByRole("textbox", { name: /^Reason/ })).toHaveValue(
      "Duplicate",
    );
    await user.click(screen.getByRole("button", { name: "Cancel request" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(action.mock.calls).toStrictEqual([
      [
        {
          recordId: "01a27925-0900-7000-8000-000000000001",
          transition: "cancel",
          from: "submitted",
          reason: "Duplicate",
        },
      ],
    ]);
  });
});

const FIRST_ID = "01a27925-0900-7000-8000-000000000011";
const LEAVING_ID = "01a27925-0900-7000-8000-000000000012";
const NEXT_ID = "01a27925-0900-7000-8000-000000000013";

function WaitingRequests({ answer }: { answer: Answer }) {
  const [ids, setIds] = useState([FIRST_ID, LEAVING_ID, NEXT_ID]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);
  router.refresh.mockImplementation(() => setIds([FIRST_ID, NEXT_ID]));
  return (
    <RowMayLeaveProvider value={rowMayLeave}>
      <div ref={regionRef} tabIndex={-1}>
        {ids.map((id) => (
          <section key={id} aria-label={id}>
            <TransitionActions
              action={async () => answer}
              recordId={id}
              status="submitted"
              transitions={[APPROVE]}
            />
          </section>
        ))}
      </div>
    </RowMayLeaveProvider>
  );
}

function menuOf(id: string): HTMLElement {
  return within(screen.getByRole("region", { name: id })).getByRole("button", {
    name: "Change status",
  });
}

describe("the menu in a list that a refresh makes shorter", () => {
  it.each([
    ["a change", SUCCESS],
    ["a refusal", STATUS_CHANGED],
  ])(
    "gets the focus of the record that left after %s, without onChanged",
    async (_what, answer) => {
      const user = userEvent.setup();
      render(inEnglish(<WaitingRequests answer={answer} />));

      await user.click(menuOf(LEAVING_ID));
      await user.click(
        await screen.findByRole("menuitem", { name: "Approve" }),
      );

      await waitFor(() =>
        expect(screen.queryByRole("region", { name: LEAVING_ID })).toBeNull(),
      );
      await expectFocusToSettleOn(() => menuOf(NEXT_ID));
    },
  );

  it.each([
    ["a change", SUCCESS],
    ["a refusal", STATUS_CHANGED],
  ])("hears before the refresh after %s", async (_what, answer) => {
    const heard: unknown[] = [];
    router.refresh.mockImplementation(() => heard.push("refresh"));
    const user = userEvent.setup();
    render(
      inEnglish(
        <RowMayLeaveProvider
          value={(rowId, control) => heard.push([rowId, control])}
        >
          <TransitionActions
            action={async () => answer}
            recordId={RECORD_ID}
            status="submitted"
            transitions={[APPROVE]}
          />
        </RowMayLeaveProvider>,
      ),
    );

    await choose(user, "Approve");

    await waitFor(() => expect(heard).toContain("refresh"));
    expect(heard).toEqual([
      ["01a27925-0900-7000-8000-000000000001", "menu"],
      "refresh",
    ]);
  });
});
