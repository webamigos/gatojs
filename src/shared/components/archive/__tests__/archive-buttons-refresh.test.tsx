import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { router, toast } = vi.hoisted(() => ({
  router: { refresh: vi.fn(), push: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast }));

import { RowMayLeaveProvider, useRowFocus } from "@/shared/hooks/use-row-focus";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { slowPages } from "@/test/slow-pages";
import { ArchiveButton } from "../archive-button";
import { RestoreButton } from "../restore-button";
import {
  afterAWhile,
  ALREADY_ARCHIVED,
  button,
  inApp,
  isOff,
  NOT_ARCHIVED,
  QUESTION,
  RECORD_ID,
  SUCCESS,
  type Answer,
  type User,
} from "./archive-buttons-fixture";

type Reason = "required" | "optional" | undefined;

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
  router.refresh.mockReset();
});

async function archive(
  user: User,
  opener: HTMLElement,
  reason?: Reason,
): Promise<void> {
  await user.click(opener);
  const dialog = within(
    await screen.findByRole(reason === undefined ? "alertdialog" : "dialog", {
      name: QUESTION,
    }),
  );
  if (reason !== undefined) {
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );
  }
  await user.click(dialog.getByRole("button", { name: "Archive" }));
}

interface Page {
  archived: boolean;
}

function openRecord(first: Page, answer: Answer, reason?: Reason) {
  const { Pages, arrive } = slowPages<Page>(router);
  const action = vi.fn(async () => answer);
  render(
    inApp(
      <Pages first={first}>
        {({ archived }) => (
          <>
            <button type="button">Elsewhere</button>
            {archived ? (
              <RestoreButton action={action} recordId={RECORD_ID} />
            ) : (
              <ArchiveButton
                action={action}
                recordId={RECORD_ID}
                reason={reason}
              />
            )}
          </>
        )}
      </Pages>,
    ),
  );
  return { action, arrive, user: userEvent.setup() };
}

async function untilRefreshStarted(): Promise<void> {
  await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
  await afterAWhile();
}

describe("the page of a record while it is refreshed", () => {
  it.each([
    ["an archive without a reason", SUCCESS, undefined],
    ["an archive with a reason", SUCCESS, "optional"],
    ["a refusal", ALREADY_ARCHIVED, undefined],
    ["a refusal of a reason", ALREADY_ARCHIVED, "required"],
  ] as const)(
    "turns the archive button off after %s, and then Restore has the focus",
    async (_what, answer, reason) => {
      const { user, action, arrive } = openRecord(
        { archived: false },
        answer,
        reason,
      );

      await archive(user, button("Archive"), reason);
      await untilRefreshStarted();

      expect(isOff(button("Archive"))).toBe(true);
      await user.click(button("Archive"));
      await afterAWhile();
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();

      await arrive({ archived: true });

      await expectFocusToSettleOn(() => button("Restore"));
      expect(isOff(button("Restore"))).toBe(false);
      expect(action).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["a restore", SUCCESS],
    ["a refusal", NOT_ARCHIVED],
  ])(
    "turns the restore button off after %s, and then Archive has the focus",
    async (_what, answer) => {
      const { user, action, arrive } = openRecord({ archived: true }, answer);

      await user.click(button("Restore"));
      await untilRefreshStarted();

      expect(isOff(button("Restore"))).toBe(true);
      await user.click(button("Restore"));
      await afterAWhile();
      expect(action).toHaveBeenCalledTimes(1);

      await arrive({ archived: false });

      await expectFocusToSettleOn(() => button("Archive"));
      expect(isOff(button("Archive"))).toBe(false);
    },
  );

  it("gives the focus back to a button that stays", async () => {
    const { user, arrive } = openRecord({ archived: true }, NOT_ARCHIVED);

    await user.click(button("Restore"));
    await untilRefreshStarted();
    await arrive({ archived: true });

    await waitFor(() => expect(isOff(button("Restore"))).toBe(false));
    await expectFocusToSettleOn(() => button("Restore"));
  });

  it("does not scroll to the button that takes the focus", async () => {
    const { user, arrive } = openRecord({ archived: false }, SUCCESS);
    await archive(user, button("Archive"));
    await untilRefreshStarted();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    await arrive({ archived: true });
    await expectFocusToSettleOn(() => button("Restore"));

    const restore = button("Restore");
    const options = focus.mock.calls.filter(
      (_call, index) => focus.mock.contexts[index] === restore,
    );
    focus.mockRestore();
    expect(options).toEqual([[{ preventScroll: true }]]);
  });

  it("does not take the focus from an element that the person moved to", async () => {
    const { user, arrive } = openRecord({ archived: false }, SUCCESS);
    await archive(user, button("Archive"));
    await untilRefreshStarted();

    await user.click(button("Elsewhere"));
    await arrive({ archived: true });

    expect(button("Restore")).toBeInTheDocument();
    await expectFocusToSettleOn(() => button("Elsewhere"));
  });
});

describe("a button that is there from the start", () => {
  it("does not take the focus", async () => {
    const { arrive } = openRecord({ archived: false }, SUCCESS);
    expect(document.body).toHaveFocus();

    await act(async () => router.refresh());
    await arrive({ archived: true });

    expect(button("Restore")).toBeInTheDocument();
    await expectFocusToSettleOn(() => document.body);
  });

  it.each([
    ["stayed", { archived: false }],
    ["was replaced", { archived: true }],
  ])(
    "does not take the focus when the record is opened again after its button %s",
    async (_what, next) => {
      const { user, arrive } = openRecord({ archived: false }, SUCCESS);
      await archive(user, button("Archive"));
      await untilRefreshStarted();
      await arrive(next);
      await afterAWhile();
      cleanup();

      render(
        inApp(
          <RestoreButton action={async () => SUCCESS} recordId={RECORD_ID} />,
        ),
      );

      expect(button("Restore")).toBeInTheDocument();
      await expectFocusToSettleOn(() => document.body);
    },
  );
});

const FIRST_ID = "01a27925-0900-7000-8000-000000000011";
const LEAVING_ID = "01a27925-0900-7000-8000-000000000012";
const NEXT_ID = "01a27925-0900-7000-8000-000000000013";

interface ListProps {
  view: "Active" | "Archived";
  answer: Answer;
  reason?: Reason;
}

function Records({ view, answer, reason }: ListProps) {
  const [ids, setIds] = useState([FIRST_ID, LEAVING_ID, NEXT_ID]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);
  router.refresh.mockImplementation(() => setIds([FIRST_ID, NEXT_ID]));
  const action = async () => answer;
  return (
    <RowMayLeaveProvider value={rowMayLeave}>
      <div ref={regionRef} tabIndex={-1}>
        {ids.map((id) => (
          <section key={id} aria-label={id}>
            {view === "Archived" ? (
              <RestoreButton action={action} recordId={id} />
            ) : (
              <ArchiveButton action={action} recordId={id} reason={reason} />
            )}
          </section>
        ))}
      </div>
    </RowMayLeaveProvider>
  );
}

function buttonOf(id: string, name: string): HTMLElement {
  return within(screen.getByRole("region", { name: id })).getByRole("button", {
    name,
  });
}

async function untilTheRowLeft(): Promise<void> {
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: LEAVING_ID })).toBeNull(),
  );
}

describe("a list that a refresh makes shorter", () => {
  it.each([
    ["an archive without a reason", SUCCESS, undefined],
    ["an archive with a reason", SUCCESS, "required"],
    ["a refusal", ALREADY_ARCHIVED, undefined],
    ["a refusal of a reason", ALREADY_ARCHIVED, "optional"],
  ] as const)(
    "moves the focus to Archive of the next row after %s",
    async (_what, answer, reason) => {
      const user = userEvent.setup();
      render(inApp(<Records view="Active" answer={answer} reason={reason} />));

      await archive(user, buttonOf(LEAVING_ID, "Archive"), reason);

      await untilTheRowLeft();
      await expectFocusToSettleOn(() => buttonOf(NEXT_ID, "Archive"));
    },
  );

  it.each([
    ["a restore", SUCCESS],
    ["a refusal", NOT_ARCHIVED],
  ])(
    "moves the focus to Restore of the next row after %s",
    async (_what, answer) => {
      const user = userEvent.setup();
      render(inApp(<Records view="Archived" answer={answer} />));

      await user.click(buttonOf(LEAVING_ID, "Restore"));

      await untilTheRowLeft();
      await expectFocusToSettleOn(() => buttonOf(NEXT_ID, "Restore"));
    },
  );

  it.each([
    ["an archive", SUCCESS],
    ["a refusal", ALREADY_ARCHIVED],
  ])("hears of the row before the refresh after %s", async (_what, answer) => {
    const heard: unknown[] = [];
    router.refresh.mockImplementation(() => heard.push("refresh"));
    const user = userEvent.setup();
    render(
      inApp(
        <RowMayLeaveProvider
          value={(rowId, control) => heard.push([rowId, control])}
        >
          <ArchiveButton action={async () => answer} recordId={RECORD_ID} />
        </RowMayLeaveProvider>,
      ),
    );

    await archive(user, button("Archive"));

    await waitFor(() => expect(heard).toContain("refresh"));
    expect(heard).toEqual([
      ["01a27925-0900-7000-8000-000000000001", "archive"],
      "refresh",
    ]);
  });
});

const DENIED: Answer = {
  success: false,
  code: "core.denied",
  error: "You do not have access to this action",
};

interface Permitted {
  ids: string[];
  permitted: string[];
}

function RecordsWithPermission({
  view,
  reason,
  permittedLater,
}: Omit<ListProps, "answer"> & { permittedLater: string[] }) {
  const [{ ids, permitted }, show] = useState<Permitted>(() => ({
    ids: [FIRST_ID, LEAVING_ID, NEXT_ID],
    permitted: [FIRST_ID, LEAVING_ID, NEXT_ID],
  }));
  const { regionRef, rowMayLeave } = useRowFocus(ids);
  router.refresh.mockImplementation(() =>
    show({
      ids: [FIRST_ID, LEAVING_ID, NEXT_ID],
      permitted: permittedLater,
    }),
  );
  const action = async () => DENIED;
  return (
    <RowMayLeaveProvider value={rowMayLeave}>
      <div ref={regionRef} role="group" aria-label="Records" tabIndex={-1}>
        {ids.map((id) => (
          <section key={id} aria-label={id}>
            {permitted.includes(id) && view === "Archived" && (
              <RestoreButton action={action} recordId={id} />
            )}
            {permitted.includes(id) && view === "Active" && (
              <ArchiveButton action={action} recordId={id} reason={reason} />
            )}
          </section>
        ))}
      </div>
    </RowMayLeaveProvider>
  );
}

const DENIED_ACTIONS = [
  ["Archive without a reason", "Active", "Archive", undefined],
  ["Archive with a reason", "Active", "Archive", "required"],
  ["Restore", "Archived", "Restore", undefined],
] as const;

async function tryDeniedAction(
  { view, reason }: Omit<ListProps, "answer">,
  permittedLater: string[],
): Promise<void> {
  const user = userEvent.setup();
  render(
    inApp(
      <RecordsWithPermission
        view={view}
        reason={reason}
        permittedLater={permittedLater}
      />,
    ),
  );
  if (view === "Archived") {
    await user.click(buttonOf(LEAVING_ID, "Restore"));
  } else {
    await archive(user, buttonOf(LEAVING_ID, "Archive"), reason);
  }
  await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
}

async function untilTheButtonLeft(): Promise<void> {
  await waitFor(() =>
    expect(
      within(screen.getByRole("region", { name: LEAVING_ID })).queryByRole(
        "button",
      ),
    ).toBeNull(),
  );
}

describe("a list whose refresh takes a refused button and keeps its row", () => {
  it.each(DENIED_ACTIONS)(
    "moves the focus to the button of the next row after %s",
    async (_what, view, name, reason) => {
      await tryDeniedAction({ view, reason }, [FIRST_ID, NEXT_ID]);

      await untilTheButtonLeft();
      await expectFocusToSettleOn(() => buttonOf(NEXT_ID, name));
    },
  );

  it.each(DENIED_ACTIONS)(
    "moves the focus to the list after %s when no button is left",
    async (_what, view, _name, reason) => {
      await tryDeniedAction({ view, reason }, []);

      await untilTheButtonLeft();
      await expectFocusToSettleOn(() =>
        screen.getByRole("group", { name: "Records" }),
      );
    },
  );

  it.each(DENIED_ACTIONS)(
    "gives the focus back after %s when the button stays",
    async (_what, view, name, reason) => {
      await tryDeniedAction({ view, reason }, [FIRST_ID, LEAVING_ID, NEXT_ID]);

      await expectFocusToSettleOn(() => buttonOf(LEAVING_ID, name));
    },
  );
});
