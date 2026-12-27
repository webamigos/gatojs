import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import enMessages from "@/app/messages/en.json";
import plMessages from "@/app/messages/pl.json";
import { expectFocusToSettleOn } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";
import { useConfirmDialog } from "../use-confirm-dialog";

type Question = Parameters<ReturnType<typeof useConfirmDialog>["confirm"]>[0];

const DELETE_REPORT: Question = {
  title: "Delete the report?",
  description: "This cannot be undone.",
  action: "Delete",
  destructive: true,
};
const PUBLISH_PAGE: Question = {
  title: "Publish the page?",
  action: "Publish",
};

const WHILE_A_LATE_ANSWER_WOULD_COME_MS = 50;

const answered = vi.fn();
const command = vi.fn();

function Asker({ questions }: { questions: Question[] }) {
  const { confirm, dialog } = useConfirmDialog();
  return (
    <>
      <button type="button">Before</button>
      {questions.map((question) => (
        <button
          key={question.title}
          type="button"
          onClick={async () => {
            const confirmed = await confirm(question);
            answered(question.title, confirmed);
            if (confirmed) {
              command(question.title);
            }
          }}
        >
          {`Ask: ${question.title}`}
        </button>
      ))}
      <button type="button">After</button>
      {dialog}
    </>
  );
}

function renderAsker(
  questions: Question[] = [DELETE_REPORT],
  {
    locale = "en",
    strict = false,
  }: { locale?: "en" | "pl"; strict?: boolean } = {},
) {
  return render(
    <TestIntlProvider
      locale={locale}
      messages={locale === "en" ? enMessages : plMessages}
    >
      <Asker questions={questions} />
    </TestIntlProvider>,
    { reactStrictMode: strict },
  );
}

function opener(title: string): HTMLElement {
  return screen.getByRole("button", { name: `Ask: ${title}`, hidden: true });
}

async function ask(title = "Delete the report?") {
  const user = userEvent.setup();
  await user.click(opener(title));
  const dialog = await screen.findByRole("alertdialog", { name: title });
  return { user, dialog };
}

type Confirm = ReturnType<typeof useConfirmDialog>["confirm"];

function HandsOutConfirm({ take }: { take: (confirm: Confirm) => void }) {
  const { confirm, dialog } = useConfirmDialog();
  return (
    <>
      <button type="button" onClick={() => take(confirm)}>
        Hand out
      </button>
      {dialog}
    </>
  );
}

function renderForAskingOutside(strict = false) {
  const handedOut: Confirm[] = [];
  const { unmount } = render(
    <TestIntlProvider locale="en" messages={enMessages}>
      <HandsOutConfirm take={(confirm) => handedOut.push(confirm)} />
    </TestIntlProvider>,
    { reactStrictMode: strict },
  );
  fireEvent.click(screen.getByRole("button", { name: "Hand out" }));
  const [confirm] = handedOut;
  function askOutsideAnEvent(question: Question) {
    void confirm(question).then((confirmed) =>
      answered(question.title, confirmed),
    );
  }
  return { askOutsideAnEvent, unmount };
}

function button(dialog: HTMLElement, name: string): HTMLElement {
  return within(dialog).getByRole("button", { name });
}

async function expectNoDialog() {
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
}

async function waitForALateAnswer() {
  await act(
    () =>
      new Promise<void>((resolve) =>
        setTimeout(resolve, WHILE_A_LATE_ANSWER_WOULD_COME_MS),
      ),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useConfirmDialog: the question", () => {
  it("shows nothing before it is asked", () => {
    renderAsker();

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Delete the report?")).not.toBeInTheDocument();
  });

  it("is an alertdialog named by the title and described by the description, without an answer yet", async () => {
    renderAsker();

    const { dialog } = await ask();

    expect(dialog).toHaveAccessibleName("Delete the report?");
    expect(dialog).toHaveAccessibleDescription("This cannot be undone.");
    await waitForALateAnswer();
    expect(answered).not.toHaveBeenCalled();
    expect(command).not.toHaveBeenCalled();
  });

  it("without a description has no description element", async () => {
    renderAsker([PUBLISH_PAGE]);

    const { dialog } = await ask("Publish the page?");

    expect(dialog).not.toHaveAttribute("aria-describedby");
    expect(
      dialog.querySelector('[data-slot="alert-dialog-description"]'),
    ).toBeNull();
  });

  it.each([
    ["en", "Cancel"],
    ["pl", "Anuluj"],
  ] as const)(
    "in %s has the buttons %s and the given action, and starts on the first",
    async (locale, cancel) => {
      renderAsker([DELETE_REPORT], { locale });

      const { dialog } = await ask();

      expect(
        within(dialog)
          .getAllByRole("button")
          .map(({ textContent }) => textContent),
      ).toEqual([cancel, "Delete"]);
      await expectFocusToSettleOn(() => button(dialog, cancel));
    },
  );

  it("has a destructive action only when it is asked for", async () => {
    renderAsker([
      DELETE_REPORT,
      PUBLISH_PAGE,
      { title: "Send it?", action: "Send", destructive: false },
    ]);

    const first = await ask("Delete the report?");
    expect(button(first.dialog, "Delete")).toHaveClass("bg-destructive");
    expect(button(first.dialog, "Cancel")).not.toHaveClass("bg-destructive");
    await first.user.click(button(first.dialog, "Cancel"));
    await expectNoDialog();

    const second = await ask("Publish the page?");
    expect(button(second.dialog, "Publish")).not.toHaveClass("bg-destructive");
    await second.user.click(button(second.dialog, "Cancel"));
    await expectNoDialog();

    const third = await ask("Send it?");
    expect(button(third.dialog, "Send")).not.toHaveClass("bg-destructive");
  });
});

describe("useConfirmDialog: the answer", () => {
  it("the action answers true and closes the dialog", async () => {
    renderAsker();
    const { user, dialog } = await ask();

    await user.click(button(dialog, "Delete"));

    await expectNoDialog();
    expect(answered.mock.calls).toEqual([["Delete the report?", true]]);
    expect(command.mock.calls).toEqual([["Delete the report?"]]);
  });

  it("Cancel answers false and closes the dialog", async () => {
    renderAsker();
    const { user, dialog } = await ask();

    await user.click(button(dialog, "Cancel"));

    await expectNoDialog();
    expect(answered.mock.calls).toEqual([["Delete the report?", false]]);
    expect(command).not.toHaveBeenCalled();
  });

  it.each(["Cancel", "Delete"])(
    "Escape with the focus on %s answers false and closes the dialog",
    async (focused) => {
      renderAsker();
      const { user, dialog } = await ask();
      await expectFocusToSettleOn(() => button(dialog, "Cancel"));
      act(() => button(dialog, focused).focus());

      await user.keyboard("{Escape}");

      await expectNoDialog();
      expect(answered.mock.calls).toEqual([["Delete the report?", false]]);
      expect(command).not.toHaveBeenCalled();
    },
  );

  it("Enter pressed again right after it opened the question answers false", async () => {
    const user = userEvent.setup();
    renderAsker();
    act(() => opener("Delete the report?").focus());
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("alertdialog");
    await expectFocusToSettleOn(() => button(dialog, "Cancel"));

    await user.keyboard("{Enter}");

    await expectNoDialog();
    expect(answered.mock.calls).toEqual([["Delete the report?", false]]);
  });

  it("a click outside neither answers nor closes the dialog", async () => {
    renderAsker();
    const { user, dialog } = await ask();
    const overlay = document.querySelector<HTMLElement>(
      '[data-slot="alert-dialog-overlay"]',
    );

    await user.click(overlay as HTMLElement);
    await user.click(document.body);
    await waitForALateAnswer();

    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole("alertdialog")).toBe(dialog);
    expect(answered).not.toHaveBeenCalled();
  });

  it("two clicks on the action before the dialog is gone answer once and run the command once", async () => {
    renderAsker();
    const { dialog } = await ask();
    const action = button(dialog, "Delete");

    act(() => {
      fireEvent.click(action);
      fireEvent.click(action);
    });

    await expectNoDialog();
    await waitForALateAnswer();
    expect(answered.mock.calls).toEqual([["Delete the report?", true]]);
    expect(command.mock.calls).toEqual([["Delete the report?"]]);
  });

  it("the next question waits for its own answer", async () => {
    renderAsker([DELETE_REPORT, PUBLISH_PAGE]);
    const first = await ask();
    await first.user.dblClick(button(first.dialog, "Delete"));
    await expectNoDialog();
    answered.mockClear();

    const second = await ask("Publish the page?");
    await waitForALateAnswer();
    expect(answered).not.toHaveBeenCalled();
    await second.user.click(button(second.dialog, "Cancel"));

    await expectNoDialog();
    expect(answered.mock.calls).toEqual([["Publish the page?", false]]);
  });

  it("works in strict mode, where React runs every effect twice", async () => {
    renderAsker([DELETE_REPORT], { strict: true });
    const { user, dialog } = await ask();
    await waitForALateAnswer();
    expect(answered).not.toHaveBeenCalled();

    await user.click(button(dialog, "Delete"));

    await expectNoDialog();
    expect(answered.mock.calls).toEqual([["Delete the report?", true]]);
  });
});

describe("useConfirmDialog: a click that belongs to a double click", () => {
  it.each([2, 3])(
    "does not answer when it is click number %i, and the next single click does",
    async (detail) => {
      renderAsker();
      const { user, dialog } = await ask();

      fireEvent.click(button(dialog, "Delete"), { detail });
      await waitForALateAnswer();

      expect(screen.getByRole("alertdialog")).toBe(dialog);
      expect(answered).not.toHaveBeenCalled();
      expect(command).not.toHaveBeenCalled();

      await user.click(button(dialog, "Delete"));

      await expectNoDialog();
      expect(answered.mock.calls).toEqual([["Delete the report?", true]]);
    },
  );

  it("leaves Cancel usable after an ignored click", async () => {
    renderAsker();
    const { user, dialog } = await ask();
    fireEvent.click(button(dialog, "Delete"), { detail: 2 });

    await user.click(button(dialog, "Cancel"));

    await expectNoDialog();
    expect(answered.mock.calls).toEqual([["Delete the report?", false]]);
  });

  it("answers true to a click with detail 1", async () => {
    renderAsker();
    const { dialog } = await ask();

    fireEvent.click(button(dialog, "Delete"), { detail: 1 });

    await expectNoDialog();
    expect(answered.mock.calls).toEqual([["Delete the report?", true]]);
  });

  it.each(["{Enter}", " "])(
    "answers true to the key '%s' on the action",
    async (key) => {
      renderAsker();
      const { user, dialog } = await ask();
      await expectFocusToSettleOn(() => button(dialog, "Cancel"));
      act(() => button(dialog, "Delete").focus());

      await user.keyboard(key);

      await expectNoDialog();
      expect(answered.mock.calls).toEqual([["Delete the report?", true]]);
    },
  );
});

describe("useConfirmDialog: a second question while one is open", () => {
  it.each([
    ["Publish", true],
    ["Cancel", false],
  ])(
    "answers the first with false and takes %s for the second only",
    async (pressed, answer) => {
      renderAsker([DELETE_REPORT, PUBLISH_PAGE]);
      const { user } = await ask("Delete the report?");

      fireEvent.click(opener("Publish the page?"));

      const dialog = await screen.findByRole("alertdialog", {
        name: "Publish the page?",
      });
      expect(answered.mock.calls).toEqual([["Delete the report?", false]]);
      expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
      expect(dialog).toHaveAccessibleDescription("");
      expect(dialog).not.toHaveTextContent("This cannot be undone.");
      expect(button(dialog, "Publish")).not.toHaveClass("bg-destructive");

      await user.click(button(dialog, pressed));

      await expectNoDialog();
      expect(answered.mock.calls).toEqual([
        ["Delete the report?", false],
        ["Publish the page?", answer],
      ]);
      expect(command.mock.calls).toEqual(
        pressed === "Publish" ? [["Publish the page?"]] : [],
      );
    },
  );
});

describe("useConfirmDialog: a component that goes away", () => {
  it.each([
    ["", false],
    [" in strict mode", true],
  ])(
    "answers the open question with false%s, without a React warning",
    async (_label, strict) => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const { unmount } = renderAsker([DELETE_REPORT], { strict });
      await ask();

      unmount();

      await waitFor(() =>
        expect(answered.mock.calls).toEqual([["Delete the report?", false]]),
      );
      expect(command).not.toHaveBeenCalled();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(consoleError).not.toHaveBeenCalled();
    },
  );
});

describe("useConfirmDialog: a question that a child asks in its effect on mount", () => {
  function AsksOnMount({ confirm }: { confirm: Confirm }) {
    useEffect(() => {
      void confirm(DELETE_REPORT).then((confirmed) =>
        answered(DELETE_REPORT.title, confirmed),
      );
    }, [confirm]);
    return null;
  }

  function Parent() {
    const { confirm, dialog } = useConfirmDialog();
    return (
      <>
        <AsksOnMount confirm={confirm} />
        {dialog}
      </>
    );
  }

  const NOTHING_BEFORE: [string, boolean][] = [];
  // WHY: strict mode runs the effect twice, and the second question answers the first with false.
  const REPLACED_BEFORE: [string, boolean][] = [["Delete the report?", false]];

  it.each([
    ["Delete", true, "", false, NOTHING_BEFORE],
    ["Cancel", false, "", false, NOTHING_BEFORE],
    ["Delete", true, " in strict mode", true, REPLACED_BEFORE],
    ["Cancel", false, " in strict mode", true, REPLACED_BEFORE],
  ])(
    "is shown, and %s reaches the child as %s%s",
    async (pressed, answer, _label, strict, before) => {
      const user = userEvent.setup();
      render(
        <TestIntlProvider locale="en" messages={enMessages}>
          <Parent />
        </TestIntlProvider>,
        { reactStrictMode: strict },
      );
      const dialog = await screen.findByRole("alertdialog", {
        name: "Delete the report?",
      });
      await waitForALateAnswer();
      expect(answered.mock.calls).toEqual(before);

      await user.click(button(dialog, pressed));

      await expectNoDialog();
      expect(answered.mock.calls).toEqual([
        ...before,
        ["Delete the report?", answer],
      ]);
    },
  );
});

describe("useConfirmDialog: a question asked after the component went away", () => {
  it.each([
    ["", false],
    [" in strict mode", true],
  ])("is answered with false%s and shows nothing", async (_label, strict) => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const { askOutsideAnEvent, unmount } = renderForAskingOutside(strict);
    unmount();

    askOutsideAnEvent(DELETE_REPORT);

    await waitFor(() =>
      expect(answered.mock.calls).toEqual([["Delete the report?", false]]),
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe("useConfirmDialog: a question asked while the answered one is closing", () => {
  function holdTheClosingAnimation() {
    const animation = Promise.withResolvers<void>();
    // WHY: jsdom has no animations; Base UI waits for the finished promise of each one.
    Object.defineProperty(HTMLElement.prototype, "getAnimations", {
      configurable: true,
      value(this: HTMLElement) {
        return this.hasAttribute("data-closed")
          ? [{ finished: animation.promise }]
          : [];
      },
    });
    return animation;
  }

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
  });

  async function expectTheSecondQuestionToWork() {
    const user = userEvent.setup();
    await waitForALateAnswer();
    const dialog = screen.getByRole("alertdialog", {
      name: "Publish the page?",
    });
    expect(answered.mock.calls).toEqual([["Delete the report?", true]]);

    await user.click(button(dialog, "Publish"));

    await expectNoDialog();
    expect(answered.mock.calls).toEqual([
      ["Delete the report?", true],
      ["Publish the page?", true],
    ]);
  }

  it("is shown when it comes in the middle of the animation", async () => {
    const animation = holdTheClosingAnimation();
    renderAsker([DELETE_REPORT, PUBLISH_PAGE]);
    const { user, dialog } = await ask();
    await user.click(button(dialog, "Delete"));
    await waitForALateAnswer();
    expect(dialog).toBeInTheDocument();

    fireEvent.click(opener("Publish the page?"));
    animation.resolve();

    await expectTheSecondQuestionToWork();
  });

  it("is shown when it comes at the moment the animation ends", async () => {
    const animation = holdTheClosingAnimation();
    const { askOutsideAnEvent } = renderForAskingOutside();
    void animation.promise.then(() => askOutsideAnEvent(PUBLISH_PAGE));
    const user = userEvent.setup();
    act(() => askOutsideAnEvent(DELETE_REPORT));
    const dialog = await screen.findByRole("alertdialog", {
      name: "Delete the report?",
    });
    await user.click(button(dialog, "Delete"));
    await waitForALateAnswer();
    expect(dialog).toBeInTheDocument();

    // WHY: act would render the new question before Base UI reports the end of the animation.
    animation.resolve();

    await expectTheSecondQuestionToWork();
  });
});

describe("useConfirmDialog: the focus after the answer", () => {
  it.each([
    ["Cancel", "{Enter}"],
    ["Cancel", "{Escape}"],
    ["Delete", "{Enter}"],
  ])(
    "with the focus on %s, %s gives it back to the button that asked",
    async (focused, key) => {
      renderAsker([PUBLISH_PAGE, DELETE_REPORT]);
      const { user, dialog } = await ask("Delete the report?");
      await expectFocusToSettleOn(() => button(dialog, "Cancel"));
      act(() => button(dialog, focused).focus());

      await user.keyboard(key);

      await expectNoDialog();
      await expectFocusToSettleOn(() => opener("Delete the report?"));
    },
  );

  it("stays where the caller puts it when the button that asked is gone", async () => {
    function Row() {
      const { confirm, dialog } = useConfirmDialog();
      const [gone, setGone] = useState(false);
      return (
        <>
          <h2 id="section" tabIndex={-1}>
            Reports
          </h2>
          {!gone && (
            <button
              type="button"
              onClick={async () => {
                if (await confirm(DELETE_REPORT)) {
                  await command();
                  document.getElementById("section")?.focus();
                  setGone(true);
                }
              }}
            >
              Ask: Delete the report?
            </button>
          )}
          {dialog}
        </>
      );
    }
    command.mockResolvedValue({ success: true });
    render(
      <TestIntlProvider locale="en" messages={enMessages}>
        <Row />
      </TestIntlProvider>,
    );
    const { user, dialog } = await ask();

    await user.click(button(dialog, "Delete"));

    await expectNoDialog();
    await expectFocusToSettleOn(() =>
      screen.getByRole("heading", { name: "Reports" }),
    );
  });
});
