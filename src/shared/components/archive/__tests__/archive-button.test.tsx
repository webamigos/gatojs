import { act, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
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
  throw new Error("the button reached server-only code");
});
vi.mock("@/shared/lib/prisma", () => {
  throw new Error("the button reached the database");
});

import type { ArchivedRecord } from "@/shared/lib/archive/archive.schemas";
import type { OperationResult } from "@/shared/types/common";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import type { ArchiveButton } from "../archive-button";
import {
  afterAWhile,
  ALREADY_ARCHIVED,
  answerLater,
  answerServiceMode,
  button,
  isOff,
  openQuestion,
  ORGANIZATION_ID,
  OTHER_RECORD_ID,
  QUESTION,
  RECORD_ID,
  renderArchive,
  SUCCESS,
  untilNoDialog,
  WARNING,
} from "./archive-buttons-fixture";

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

describe("the question before an archive", () => {
  it.each([
    [
      "en",
      "Archive",
      "Archive this record?",
      "The record disappears from the lists. You can restore it later.",
      "Cancel",
    ],
    [
      "pl",
      "Archiwizuj",
      "Przenieść do archiwum?",
      "Rekord zniknie z list. Możesz go później przywrócić.",
      "Anuluj",
    ],
  ] as const)(
    "says in %s what happens and has no field",
    async (locale, archive, title, warning, cancel) => {
      const { user, action } = renderArchive({ locale });
      expect(screen.queryByRole("alertdialog")).toBeNull();

      await user.click(button(archive));

      const dialog = await screen.findByRole("alertdialog", { name: title });
      expect(dialog).toHaveAccessibleDescription(warning);
      expect(within(dialog).queryByRole("textbox")).toBeNull();
      expect(
        within(dialog)
          .getAllByRole("button")
          .map(({ textContent }) => textContent),
      ).toEqual([cancel, archive]);
      expect(action).not.toHaveBeenCalled();
    },
  );

  it("shows the text of the project instead of the general one", async () => {
    const { user } = renderArchive({
      description: "3 open items are archived too",
    });

    await openQuestion(user);

    const dialog = screen.getByRole("alertdialog", { name: QUESTION });
    expect(dialog).toHaveAccessibleDescription("3 open items are archived too");
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it.each(["Cancel", "Escape"])(
    "archives nothing after %s and gives the focus back",
    async (way) => {
      const { user, action, onChanged } = renderArchive();
      const question = await openQuestion(user);

      if (way === "Cancel") {
        await user.click(question.getByRole("button", { name: "Cancel" }));
      } else {
        await user.keyboard("{Escape}");
      }

      await untilNoDialog();
      await expectFocusToSettleOn(() => button("Archive"));
      expect(isOff(button("Archive"))).toBe(false);
      expect(action).not.toHaveBeenCalled();
      expect(onChanged).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it("is not answered by a double click on the button that asks", async () => {
    const { user, action } = renderArchive();

    await user.dblClick(button("Archive"));
    await screen.findByRole("alertdialog", { name: QUESTION });
    await afterAWhile();

    expect(
      screen.getByRole("alertdialog", { name: QUESTION }),
    ).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
  });
});

describe("a confirmed archive", () => {
  it.each([
    ["en", "Archive", "Archived"],
    ["pl", "Archiwizuj", "Przeniesiono do archiwum"],
  ] as const)(
    "sends the id, says it worked and refreshes in %s",
    async (locale, archive, archived) => {
      const { user, action, onChanged } = renderArchive({ locale });
      await user.click(button(archive));
      const question = within(await screen.findByRole("alertdialog"));

      await user.click(question.getByRole("button", { name: archive }));

      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(action.mock.calls).toStrictEqual([[{ recordId: RECORD_ID }]]);
      expect(toast.success.mock.calls).toEqual([[archived]]);
      expect(toast.error).not.toHaveBeenCalled();
      expect(onChanged).toHaveBeenCalledTimes(1);
      await untilNoDialog();
      await expectFocusToSettleOn(() => button(archive));
    },
  );

  it("needs no data in the answer and nobody who listens", async () => {
    const { user, action } = renderArchive({ listens: false });
    action.mockResolvedValue({ success: true });
    const question = await openQuestion(user);

    await user.click(question.getByRole("button", { name: "Archive" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(toast.success.mock.calls).toEqual([["Archived"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("runs once for a double click", async () => {
    const { user, action } = renderArchive();
    const { answer } = answerLater(action);
    const question = await openQuestion(user);

    await user.dblClick(question.getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(action).toHaveBeenCalled());
    await answer(SUCCESS);

    await untilNoDialog();
    await afterAWhile();
    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("runs once for two activations before the page can react", async () => {
    const { user, action } = renderArchive();
    const question = await openQuestion(user);
    const confirm = question.getByRole("button", { name: "Archive" });

    await act(async () => {
      confirm.click();
      confirm.click();
    });

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    await afterAWhile();
    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("turns the button off until the answer is there", async () => {
    const { user, action } = renderArchive();
    const { answer } = answerLater(action);
    const question = await openQuestion(user);
    await user.click(question.getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await untilNoDialog();

    expect(isOff(button("Archive"))).toBe(true);
    await user.click(button("Archive"));
    await afterAWhile();
    expect(screen.queryByRole("alertdialog")).toBeNull();

    await answer(SUCCESS);

    await waitFor(() => expect(isOff(button("Archive"))).toBe(false));
    expect(action).toHaveBeenCalledTimes(1);
    await expectFocusToSettleOn(() => button("Archive"));
  });

  it("archives the record it asked about when the page shows another one", async () => {
    const { user, action, showRecord } = renderArchive();
    const question = await openQuestion(user);

    showRecord(OTHER_RECORD_ID);
    await user.click(question.getByRole("button", { name: "Archive" }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls).toStrictEqual([
      [{ recordId: "01a27925-0900-7000-8000-000000000001" }],
    ]);
    await untilNoDialog();
    await expectFocusToSettleOn(() => button("Archive"));
  });

  it("works from the keyboard alone", async () => {
    const { user, action } = renderArchive();

    await user.tab();
    expect(button("Archive")).toHaveFocus();
    await user.keyboard("{Enter}");
    const question = within(
      await screen.findByRole("alertdialog", { name: QUESTION }),
    );
    await waitFor(() =>
      expect(question.getByRole("button", { name: "Cancel" })).toHaveFocus(),
    );
    await user.tab();
    expect(question.getByRole("button", { name: "Archive" })).toHaveFocus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await untilNoDialog();
    await expectFocusToSettleOn(() => button("Archive"));
  });

  it("takes a command that returns the archived record", () => {
    type Command = (
      input: unknown,
      confirmation?: unknown,
    ) => Promise<OperationResult<ArchivedRecord>>;
    type Props = ComponentProps<typeof ArchiveButton>;
    expectTypeOf<Command>().toExtend<Props["action"]>();
  });
});

describe("an archive that fails", () => {
  it("says that somebody was first and refreshes", async () => {
    const { user, action, onChanged } = renderArchive();
    action.mockResolvedValue(ALREADY_ARCHIVED);
    const question = await openQuestion(user);

    await user.click(question.getByRole("button", { name: "Archive" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(toast.error.mock.calls).toEqual([
      ["This record is already archived"],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    await untilNoDialog();
    await expectFocusToSettleOn(() => button("Archive"));
  });

  it("shows a general text when the answer has none", async () => {
    const { user, action } = renderArchive();
    action.mockResolvedValue({ success: false });
    const question = await openQuestion(user);

    await user.click(question.getByRole("button", { name: "Archive" }));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Something went wrong. Please try again."],
      ]),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    ["en", "Archive", "Connection error. Please try again.", "Archived"],
    [
      "pl",
      "Archiwizuj",
      "Wystąpił błąd połączenia. Spróbuj ponownie.",
      "Przeniesiono do archiwum",
    ],
  ] as const)(
    "can be repeated after a lost connection in %s",
    async (locale, archive, lost, archived) => {
      const { user, action, onChanged } = renderArchive({ locale });
      action.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const confirm = async () => {
        await user.click(button(archive));
        const question = within(await screen.findByRole("alertdialog"));
        await user.click(question.getByRole("button", { name: archive }));
      };

      await confirm();

      await waitFor(() => expect(toast.error.mock.calls).toEqual([[lost]]));
      expect(toast.success).not.toHaveBeenCalled();
      expect(onChanged).not.toHaveBeenCalled();
      await untilNoDialog();
      await expectFocusToSettleOn(() => button(archive));
      expect(isOff(button(archive))).toBe(false);

      await confirm();

      await waitFor(() =>
        expect(toast.success.mock.calls).toEqual([[archived]]),
      );
      expect(action).toHaveBeenCalledTimes(2);
    },
  );
});

describe("an archive in service mode", () => {
  it("asks for the service mode second and passes the confirmation on", async () => {
    const { user, action } = renderArchive({ serviceMode: true });

    const question = await openQuestion(user);
    expect(screen.queryByRole("alertdialog", { name: "Service mode" })).toBe(
      null,
    );
    await user.click(question.getByRole("button", { name: "Archive" }));
    await screen.findByRole("alertdialog", { name: "Service mode" });
    expect(action).not.toHaveBeenCalled();
    await answerServiceMode(user, "Change");

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Archived"]]),
    );
    expect(action.mock.calls).toStrictEqual([
      [
        { recordId: RECORD_ID },
        { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
      ],
    ]);
    await untilNoDialog();
    await expectFocusToSettleOn(() => button("Archive"));
  });

  it("does nothing after Cancel, and the button can be used again", async () => {
    const { user, action, onChanged } = renderArchive({ serviceMode: true });
    const question = await openQuestion(user);
    await user.click(question.getByRole("button", { name: "Archive" }));

    await answerServiceMode(user, "Cancel");

    await untilNoDialog();
    await expectFocusToSettleOn(() => button("Archive"));
    expect(isOff(button("Archive"))).toBe(false);
    expect(action).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("never asks for it when the first question was refused", async () => {
    const { user, action } = renderArchive({ serviceMode: true });
    const question = await openQuestion(user);

    await user.click(question.getByRole("button", { name: "Cancel" }));

    await untilNoDialog();
    await afterAWhile();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });
});

describe("the name of the archive button", () => {
  it.each([
    ["en", "REQ/1/01/2027", "Archive", "Archive: REQ/1/01/2027"],
    ["pl", "REQ/1/01/2027", "Archiwizuj", "Archiwizuj: REQ/1/01/2027"],
    ["en", "{REQ} <b>1</b>", "Archive", "Archive: {REQ} <b>1</b>"],
    ["en", undefined, "Archive", "Archive"],
    ["pl", undefined, "Archiwizuj", "Archiwizuj"],
  ] as const)(
    "in %s with the label %s",
    (locale, recordLabel, visible, name) => {
      renderArchive({ locale, recordLabel });

      expect(screen.getByRole("button")).toHaveAccessibleName(name);
      expect(screen.getByRole("button").textContent).toBe(visible);
    },
  );
});
