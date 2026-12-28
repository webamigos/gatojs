import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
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
import {
  afterAWhile,
  ALREADY_ARCHIVED,
  answerLater,
  answerServiceMode,
  button,
  isOff,
  openReasonDialog,
  ORGANIZATION_ID,
  OTHER_RECORD_ID,
  QUESTION,
  reasonField,
  RECORD_ID,
  renderArchive,
  SUCCESS,
  untilNoDialog,
  WARNING,
  type User,
} from "./archive-buttons-fixture";

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

async function confirm(user: User): Promise<void> {
  const dialog = await screen.findByRole("dialog", { name: QUESTION });
  await user.click(within(dialog).getByRole("button", { name: "Archive" }));
}

async function openWithText(user: User, text: string): Promise<void> {
  await openReasonDialog(user);
  await user.click(reasonField());
  await user.paste(text);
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

function counter(): string | undefined {
  return screen.getByText(/^\d+\s*\/\s*1000$/).textContent?.replace(/\s/g, "");
}

describe("the dialog that asks for a reason", () => {
  it.each([
    ["en", "Archive", "Archive this record?", WARNING, "Reason", "Cancel"],
    [
      "pl",
      "Archiwizuj",
      "Przenieść do archiwum?",
      "Rekord zniknie z list. Możesz go później przywrócić.",
      "Powód",
      "Anuluj",
    ],
  ] as const)(
    "has the same question, a field and a counter in %s",
    async (locale, archive, title, warning, label, cancel) => {
      const { user, action } = renderArchive({ locale, reason: "optional" });

      await user.click(button(archive));

      const dialog = await screen.findByRole("dialog", { name: title });
      expect(dialog).toHaveAccessibleDescription(
        expect.stringContaining(warning),
      );
      const inside = within(dialog);
      expect(inside.getByRole("textbox", { name: label })).toHaveValue("");
      expect(inside.getByRole("button", { name: cancel })).toBeEnabled();
      expect(inside.getByRole("button", { name: archive })).toBeEnabled();
      expect(counter()).toBe("0/1000");
      expect(action).not.toHaveBeenCalled();
    },
  );

  it("shows the text of the project instead of the general one", async () => {
    const { user } = renderArchive({
      reason: "required",
      description: "3 open items are archived too",
    });

    await openReasonDialog(user);

    expect(
      screen.getByRole("dialog", { name: QUESTION }),
    ).toHaveAccessibleDescription(
      expect.stringContaining("3 open items are archived too"),
    );
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it("marks a required field", async () => {
    const { user } = renderArchive({ reason: "required" });

    await openReasonDialog(user);

    expect(reasonField()).toHaveAttribute("aria-required", "true");
    expect(screen.getByText("Reason")).toHaveTextContent(/^Reason\s*\*$/);
    expect(reasonField()).not.toHaveAttribute("aria-invalid", "true");
  });

  it("does not mark an optional field", async () => {
    const { user } = renderArchive({ reason: "optional" });

    await openReasonDialog(user);

    expect(reasonField()).not.toHaveAttribute("aria-required", "true");
    expect(reasonField()).not.toHaveAttribute("required");
    expect(screen.getByText("Reason")).toHaveTextContent(/^Reason$/);
    expect(reasonField()).not.toHaveAttribute("aria-invalid", "true");
  });

  it("counts the characters while they are typed", async () => {
    const { user } = renderArchive({ reason: "optional" });
    await openReasonDialog(user);

    await user.type(reasonField(), "Duplicate");

    expect(counter()).toBe("9/1000");
  });

  it("does not count the spaces around the text, which are not stored", async () => {
    const { user } = renderArchive({ reason: "optional" });

    await openWithText(user, "  ab  ");

    expect(reasonField()).toHaveValue("  ab  ");
    expect(counter()).toBe("2/1000");
  });

  it("is not answered by the second click of a double click that lands on Archive", async () => {
    const { user, action } = renderArchive({ reason: "optional" });
    const dialog = await openReasonDialog(user);

    fireEvent.click(dialog.getByRole("button", { name: "Archive" }), {
      detail: 2,
    });
    await afterAWhile();

    expect(screen.getByRole("dialog", { name: QUESTION })).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
  });

  it("stays with its text after a click on the backdrop", async () => {
    const { user, action } = renderArchive({ reason: "optional" });
    await openReasonDialog(user);
    await user.type(reasonField(), "Duplicate");

    await user.click(backdrop());
    await afterAWhile();

    expect(screen.getByRole("dialog", { name: QUESTION })).toBeInTheDocument();
    expect(reasonField()).toHaveValue("Duplicate");
    expect(action).not.toHaveBeenCalled();
  });

  it("is not answered by a double click on the button that opens it", async () => {
    const { user, action } = renderArchive({ reason: "optional" });

    await user.dblClick(button("Archive"));
    await screen.findByRole("dialog", { name: QUESTION });
    await afterAWhile();

    expect(screen.getByRole("dialog", { name: QUESTION })).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
  });
});

describe("a reason that is refused at the field", () => {
  it.each([
    ["en", "nothing", "", "Enter a reason for archiving"],
    ["en", "only spaces", "   ", "Enter a reason for archiving"],
    [
      "en",
      "only invisible characters",
      "\u200b\u2060",
      "Enter a reason for archiving",
    ],
    ["pl", "nothing", "", "Podaj powód archiwizacji"],
    ["pl", "only spaces", "   ", "Podaj powód archiwizacji"],
  ] as const)(
    "in %s because it is required and has %s",
    async (locale, _what, text, message) => {
      const { user, action } = renderArchive({ locale, reason: "required" });
      const archive = locale === "en" ? "Archive" : "Archiwizuj";
      await user.click(button(archive));
      const dialog = within(await screen.findByRole("dialog"));
      const field = dialog.getByRole("textbox");
      if (text !== "") {
        await user.type(field, text);
      }

      await user.click(dialog.getByRole("button", { name: archive }));

      expect(await dialog.findByText(message)).toBeInTheDocument();
      expect(field).toHaveAttribute("aria-invalid", "true");
      expect(field).toHaveAccessibleDescription(
        expect.stringContaining(message),
      );
      await afterAWhile();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(action).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "en",
      "required",
      "The reason for archiving can have at most 1,000 characters",
    ],
    [
      "en",
      "optional",
      "The reason for archiving can have at most 1,000 characters",
    ],
    ["pl", "optional", "Powód archiwizacji może mieć najwyżej 1000 znaków"],
  ] as const)(
    "in %s because it is %s and has 1,001 characters",
    async (locale, reason, message) => {
      const { user, action } = renderArchive({ locale, reason });
      const archive = locale === "en" ? "Archive" : "Archiwizuj";
      await user.click(button(archive));
      const dialog = within(await screen.findByRole("dialog"));
      const field = dialog.getByRole("textbox");
      await user.click(field);
      await user.paste("a".repeat(1001));
      expect(counter()).toBe("1001/1000");

      await user.click(dialog.getByRole("button", { name: archive }));

      expect(await dialog.findByText(message)).toBeInTheDocument();
      expect(field).toHaveAttribute("aria-invalid", "true");
      expect(field).toHaveAccessibleDescription(
        expect.stringContaining(message),
      );
      expect(field).toHaveValue("a".repeat(1001));
      expect(action).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["en", "required", "half of a surrogate pair", "x\ud800", "Invalid data"],
    ["en", "optional", "half of a surrogate pair", "\udc00x", "Invalid data"],
    ["en", "optional", "a null character", "a\u0000b", "Invalid data"],
    [
      "pl",
      "optional",
      "half of a surrogate pair",
      "x\ud800",
      "Nieprawidłowe dane",
    ],
  ] as const)(
    "in %s because it is %s and has %s",
    async (locale, reason, _what, text, message) => {
      const { user, action } = renderArchive({ locale, reason });
      const archive = locale === "en" ? "Archive" : "Archiwizuj";
      await user.click(button(archive));
      const dialog = within(await screen.findByRole("dialog"));
      const field = dialog.getByRole("textbox");
      fireEvent.change(field, { target: { value: text } });
      expect(field).toHaveValue(text);

      await user.click(dialog.getByRole("button", { name: archive }));

      await waitFor(() =>
        expect(field).toHaveAttribute("aria-invalid", "true"),
      );
      expect(field).toHaveAccessibleDescription(
        expect.stringContaining(message),
      );
      expect(action).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it("can be corrected and sent", async () => {
    const { user, action } = renderArchive({ reason: "required" });
    await openReasonDialog(user);
    await confirm(user);
    await screen.findByText("Enter a reason for archiving");

    await user.type(reasonField(), "Duplicate");
    await confirm(user);

    await untilNoDialog();
    expect(action.mock.calls).toStrictEqual([
      [{ recordId: RECORD_ID, reason: "Duplicate" }],
    ]);
  });

  it("is not asked about in service mode", async () => {
    const { user, action } = renderArchive({
      reason: "required",
      serviceMode: true,
    });
    await openReasonDialog(user);

    await confirm(user);

    await screen.findByText("Enter a reason for archiving");
    await afterAWhile();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });
});

describe("a confirmed archive with a reason", () => {
  it.each(["required", "optional"] as const)(
    "sends the %s reason once, says it worked and refreshes",
    async (reason) => {
      const { user, action, onChanged } = renderArchive({ reason });
      await openReasonDialog(user);
      await user.type(reasonField(), "Duplicate");

      await confirm(user);

      await untilNoDialog();
      expect(action.mock.calls).toStrictEqual([
        [{ recordId: RECORD_ID, reason: "Duplicate" }],
      ]);
      expect(toast.success.mock.calls).toEqual([["Archived"]]);
      expect(toast.error).not.toHaveBeenCalled();
      expect(onChanged).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
      await expectFocusToSettleOn(() => button("Archive"));
    },
  );

  it.each([
    ["nothing", ""],
    ["only spaces", "   "],
    ["only invisible characters", "\u200b\u2060"],
  ])("has no reason key for an optional field with %s", async (_what, text) => {
    const { user, action } = renderArchive({ reason: "optional" });
    await openReasonDialog(user);
    if (text !== "") {
      await user.type(reasonField(), text);
    }

    await confirm(user);

    await untilNoDialog();
    expect(action.mock.calls).toStrictEqual([[{ recordId: RECORD_ID }]]);
  });

  it.each([
    ["1,000 characters", "a".repeat(1000)],
    ["1,000 characters between two spaces", ` ${"a".repeat(1000)} `],
    ["a whole emoji", "Duplicate \u{1f5c4}"],
    ["visible text with invisible characters", "Dupli\u200bcate\u2060"],
  ])("accepts %s", async (_what, text) => {
    const { user, action } = renderArchive({ reason: "required" });
    await openWithText(user, text);

    await confirm(user);

    await untilNoDialog();
    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("needs no data in the answer and nobody who listens", async () => {
    const { user, action } = renderArchive({
      reason: "optional",
      listens: false,
    });
    action.mockResolvedValue({ success: true });
    await openReasonDialog(user);

    await confirm(user);

    await untilNoDialog();
    expect(toast.success.mock.calls).toEqual([["Archived"]]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("runs once for a double click", async () => {
    const { user, action } = renderArchive({ reason: "required" });
    const { answer } = answerLater(action);
    const dialog = await openReasonDialog(user);
    await user.type(reasonField(), "Duplicate");

    await user.dblClick(dialog.getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(action).toHaveBeenCalled());
    await answer(SUCCESS);

    await untilNoDialog();
    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("runs once for two activations before the page can react", async () => {
    const { user, action } = renderArchive({ reason: "optional" });
    const { answer } = answerLater(action);
    const dialog = await openReasonDialog(user);
    const archive = dialog.getByRole("button", { name: "Archive" });

    await act(async () => {
      archive.click();
      archive.click();
    });
    await waitFor(() => expect(action).toHaveBeenCalled());
    await answer(SUCCESS);

    await untilNoDialog();
    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("archives the record it asked about when the page shows another one", async () => {
    const { user, action, showRecord } = renderArchive({ reason: "optional" });
    await openReasonDialog(user);
    await user.type(reasonField(), "Duplicate");

    showRecord(OTHER_RECORD_ID);
    await confirm(user);

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls).toStrictEqual([
      [
        {
          recordId: "01a27925-0900-7000-8000-000000000001",
          reason: "Duplicate",
        },
      ],
    ]);
  });
});

describe("a dialog that is closed without an archive", () => {
  it.each(["Cancel", "Escape"])(
    "with %s sends nothing, gives the focus back and forgets the text",
    async (way) => {
      const { user, action } = renderArchive({ reason: "required" });
      const dialog = await openReasonDialog(user);
      await user.type(reasonField(), "Duplicate");

      if (way === "Cancel") {
        await user.click(dialog.getByRole("button", { name: "Cancel" }));
      } else {
        await user.keyboard("{Escape}");
      }

      await untilNoDialog();
      await expectFocusToSettleOn(() => button("Archive"));
      expect(action).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
      await openReasonDialog(user);
      expect(reasonField()).toHaveValue("");
      expect(counter()).toBe("0/1000");
    },
  );

  it("forgets the error too", async () => {
    const { user } = renderArchive({ reason: "required" });
    await openReasonDialog(user);
    await confirm(user);
    await screen.findByText("Enter a reason for archiving");
    await user.keyboard("{Escape}");
    await untilNoDialog();

    await openReasonDialog(user);

    expect(screen.queryByText("Enter a reason for archiving")).toBeNull();
    expect(reasonField()).not.toHaveAttribute("aria-invalid", "true");
  });

  it("is empty after an archive that worked", async () => {
    const { user } = renderArchive({ reason: "optional" });
    await openReasonDialog(user);
    await user.type(reasonField(), "Duplicate");
    await confirm(user);
    await untilNoDialog();
    await waitFor(() => expect(isOff(button("Archive"))).toBe(false));

    await openReasonDialog(user);

    expect(reasonField()).toHaveValue("");
  });
});

describe("an archive with a reason that fails", () => {
  it("keeps the dialog, the text and the focus after a lost connection", async () => {
    const { user, action, onChanged } = renderArchive({ reason: "required" });
    const { fail } = answerLater(action);
    await openReasonDialog(user);
    await user.type(reasonField(), "Duplicate");
    await confirm(user);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));

    await user.keyboard("{Escape}");
    await fail();

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    await afterAWhile();
    expect(toast.success).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: QUESTION });
    expect(reasonField()).toHaveValue("Duplicate");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await confirm(user);

    await untilNoDialog();
    expect(action.mock.calls).toStrictEqual([
      [{ recordId: RECORD_ID, reason: "Duplicate" }],
      [{ recordId: RECORD_ID, reason: "Duplicate" }],
    ]);
    expect(toast.success.mock.calls).toEqual([["Archived"]]);
    await expectFocusToSettleOn(() => button("Archive"));
  });

  it("says that somebody was first, closes and refreshes", async () => {
    const { user, action, onChanged } = renderArchive({ reason: "required" });
    action.mockResolvedValue(ALREADY_ARCHIVED);
    await openReasonDialog(user);
    await user.type(reasonField(), "Duplicate");

    await confirm(user);

    await untilNoDialog();
    expect(toast.error.mock.calls).toEqual([
      ["This record is already archived"],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
    await expectFocusToSettleOn(() => button("Archive"));
  });

  it.each([
    "core.record-not-found",
    "core.denied",
    "core.impersonation-blocked",
  ])("closes for %s, where a retry cannot help", async (code) => {
    const { user, action } = renderArchive({ reason: "optional" });
    action.mockResolvedValue({
      success: false,
      code,
      error: "Refused by the server",
    });
    await openReasonDialog(user);
    await user.type(reasonField(), "Duplicate");

    await confirm(user);

    await untilNoDialog();
    expect(toast.error.mock.calls).toEqual([["Refused by the server"]]);
    await expectFocusToSettleOn(() => button("Archive"));
  });

  it.each([
    ["requests.archive-failed", "Refused by the server"],
    [undefined, "Something went wrong. Please try again."],
  ])("keeps the dialog and the text for the code %s", async (code, message) => {
    const { user, action } = renderArchive({ reason: "optional" });
    action.mockResolvedValueOnce({
      success: false,
      code,
      error: code && "Refused by the server",
    });
    await openReasonDialog(user);
    await user.type(reasonField(), "Duplicate");

    await confirm(user);

    await waitFor(() => expect(toast.error.mock.calls).toEqual([[message]]));
    await afterAWhile();
    expect(reasonField()).toHaveValue("Duplicate");
    expect(screen.getByRole("dialog", { name: QUESTION })).toContainElement(
      document.activeElement as HTMLElement,
    );

    await confirm(user);

    await untilNoDialog();
    expect(action).toHaveBeenCalledTimes(2);
    expect(toast.success.mock.calls).toEqual([["Archived"]]);
  });
});

describe("an archive with a reason in service mode", () => {
  it("asks second, keeps the text after Cancel and sends it after the confirmation", async () => {
    const { user, action, onChanged } = renderArchive({
      reason: "required",
      serviceMode: true,
    });
    await openReasonDialog(user);
    await user.type(reasonField(), "Duplicate");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await confirm(user);

    await answerServiceMode(user, "Cancel");

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await afterAWhile();
    expect(action).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(reasonField()).toHaveValue("Duplicate");
    expect(screen.getByRole("dialog", { name: QUESTION })).toContainElement(
      document.activeElement as HTMLElement,
    );

    await confirm(user);
    await answerServiceMode(user, "Change");

    await untilNoDialog();
    expect(action.mock.calls).toStrictEqual([
      [
        { recordId: RECORD_ID, reason: "Duplicate" },
        { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
      ],
    ]);
    await expectFocusToSettleOn(() => button("Archive"));
  });
});
