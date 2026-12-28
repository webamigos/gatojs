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

import type { OperationResult } from "@/shared/types/common";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import type { StatusTransition } from "../../contracts/transition.schemas";
import {
  answerServiceMode,
  choose,
  isOff,
  menuButton,
  openDialog,
  ORGANIZATION_ID,
  RECORD_ID,
  refusal,
  renderActions,
  SUCCESS,
} from "./transition-actions-fixture";

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

async function untilClosed(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

const CANCEL_INPUT = {
  recordId: RECORD_ID,
  transition: "cancel",
  from: "submitted",
};

describe("a transition with a required reason", () => {
  it("asks for the reason first and sends it", async () => {
    const { user, action, onChanged } = renderActions();

    const dialog = await openDialog(user, "Cancel request");
    expect(action).not.toHaveBeenCalled();
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );
    await user.click(dialog.getByRole("button", { name: "Cancel request" }));

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...CANCEL_INPUT, reason: "Duplicate" }],
    ]);
    expect(toast.success.mock.calls).toEqual([["Status changed"]]);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    await expectFocusToSettleOn(() => menuButton());
  });

  it.each([
    ["en", "nothing", "", "Change status", /^Reason/, "Enter a reason"],
    ["en", "only spaces", "   ", "Change status", /^Reason/, "Enter a reason"],
    ["pl", "nothing", "", "Zmień status", /^Powód/, "Podaj powód"],
    [
      "en",
      "only invisible characters",
      "\u200b\u2060",
      "Change status",
      /^Reason/,
      "Enter a reason",
    ],
    [
      "pl",
      "only invisible characters",
      "\u200b\u2060",
      "Zmień status",
      /^Powód/,
      "Podaj powód",
    ],
  ] as const)(
    "is not sent in %s with %s",
    async (locale, _what, reason, menu, field, message) => {
      const { user, action } = renderActions({ locale });
      await choose(user, "Cancel request", menu);
      const textbox = await screen.findByRole("textbox", { name: field });
      expect(textbox).not.toHaveAttribute("aria-invalid", "true");

      if (reason !== "") {
        await user.type(textbox, reason);
      }
      await user.click(screen.getByRole("button", { name: "Cancel request" }));

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(textbox).toHaveAttribute("aria-invalid", "true");
      expect(textbox).toHaveAccessibleDescription(
        expect.stringContaining(message),
      );
      expect(action).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["en", "Change status", /^Reason/, /1[,.\s]?000 characters/],
    ["pl", "Zmień status", /^Powód/, /1[,.\s]?000 znaków/],
  ] as const)(
    "names the limit in %s when the reason has 1001 characters",
    async (locale, menu, field, message) => {
      const { user, action } = renderActions({ locale });
      await choose(user, "Cancel request", menu);
      const textbox = await screen.findByRole("textbox", { name: field });

      await user.click(textbox);
      await user.paste("a".repeat(1001));
      await user.click(screen.getByRole("button", { name: "Cancel request" }));

      await waitFor(() =>
        expect(textbox).toHaveAttribute("aria-invalid", "true"),
      );
      expect(textbox).toHaveAccessibleDescription(
        expect.stringMatching(message),
      );
      expect(textbox).toHaveValue("a".repeat(1001));
      expect(action).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it("accepts a reason of 1000 characters", async () => {
    const { user, action } = renderActions();
    const dialog = await openDialog(user, "Cancel request");

    await user.click(dialog.getByRole("textbox", { name: /^Reason/ }));
    await user.paste("a".repeat(1000));
    await user.click(dialog.getByRole("button", { name: "Cancel request" }));

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...CANCEL_INPUT, reason: "a".repeat(1000) }],
    ]);
  });

  it("sends visible text with its invisible characters", async () => {
    const { user, action } = renderActions();
    const dialog = await openDialog(user, "Cancel request");

    await user.click(dialog.getByRole("textbox", { name: /^Reason/ }));
    await user.paste("Dupli\u200bcate\u2060");
    await user.click(dialog.getByRole("button", { name: "Cancel request" }));

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...CANCEL_INPUT, reason: "Dupli\u200bcate\u2060" }],
    ]);
  });

  it("runs once for a double click", async () => {
    const { user, action } = renderActions();
    const answer = Promise.withResolvers<OperationResult<StatusTransition>>();
    action.mockReturnValue(answer.promise);
    const dialog = await openDialog(user, "Cancel request");
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );

    await user.dblClick(dialog.getByRole("button", { name: "Cancel request" }));
    await act(async () => answer.resolve(SUCCESS));

    await untilClosed();
    expect(action).toHaveBeenCalledTimes(1);
  });
});

function counter(): string | undefined {
  return screen.getByText(/^\d+\s*\/\s*1000$/).textContent?.replace(/\s/g, "");
}

describe("the check of a reason before it is sent, as in the archive", () => {
  it.each([
    ["  ab  ", "2/1000"],
    ["   ", "0/1000"],
    [` ${"a".repeat(1000)} `, "1000/1000"],
    ["a".repeat(1001), "1001/1000"],
    ["\u{1f600}", "2/1000"],
  ])(
    "counts only the characters that are stored (case %#)",
    async (text, shown) => {
      const { user } = renderActions();
      const dialog = await openDialog(user, "Return to author");
      expect(counter()).toBe("0/1000");

      await user.click(dialog.getByRole("textbox", { name: /^Reason/ }));
      await user.paste(text);

      expect(counter()).toBe(shown);
    },
  );

  it("sends 1,000 characters without the spaces around them", async () => {
    const { user, action } = renderActions();
    const dialog = await openDialog(user, "Cancel request");

    await user.click(dialog.getByRole("textbox", { name: /^Reason/ }));
    await user.paste(` ${"a".repeat(1000)} `);
    await user.click(dialog.getByRole("button", { name: "Cancel request" }));

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...CANCEL_INPUT, reason: "a".repeat(1000) }],
    ]);
  });

  it.each(["\u200b\u2060", "   "])(
    "sends no reason for an optional %j",
    async (text) => {
      const { user, action } = renderActions();
      const dialog = await openDialog(user, "Return to author");

      await user.click(dialog.getByRole("textbox", { name: /^Reason/ }));
      await user.paste(text);
      await user.click(
        dialog.getByRole("button", { name: "Return to author" }),
      );

      await untilClosed();
      expect(action.mock.calls).toStrictEqual([
        [{ recordId: RECORD_ID, transition: "return", from: "submitted" }],
      ]);
    },
  );

  it("refuses an optional reason of 1,001 characters", async () => {
    const { user, action } = renderActions();
    const dialog = await openDialog(user, "Return to author");
    const field = dialog.getByRole("textbox", { name: /^Reason/ });

    await user.click(field);
    await user.paste("a".repeat(1001));
    await user.click(dialog.getByRole("button", { name: "Return to author" }));

    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"));
    expect(field).toHaveAccessibleDescription(
      expect.stringContaining("The reason can have at most 1,000 characters"),
    );
    expect(action).not.toHaveBeenCalled();
  });

  it.each([
    ["en", "Cancel request", "a\u0000b", "Invalid data"],
    ["en", "Return to author", "x\ud800", "Invalid data"],
    ["en", "Return to author", "\udc00x", "Invalid data"],
    ["pl", "Return to author", "x\ud800", "Nieprawidłowe dane"],
  ] as const)(
    "refuses in %s for %s a text that cannot be stored (case %#)",
    async (locale, label, text, message) => {
      const { user, action } = renderActions({ locale });
      await choose(
        user,
        label,
        locale === "en" ? "Change status" : "Zmień status",
      );
      const dialog = within(await screen.findByRole("dialog"));
      const field = dialog.getByRole("textbox");
      fireEvent.change(field, { target: { value: text } });
      expect(field).toHaveValue(text);

      await user.click(dialog.getByRole("button", { name: label }));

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
});

describe("two activations of the confirm button before the page can react", () => {
  it("run the transition once", async () => {
    const { user, action } = renderActions();
    const answer = Promise.withResolvers<OperationResult<StatusTransition>>();
    action.mockReturnValue(answer.promise);
    const dialog = await openDialog(user, "Discard");
    const confirm = dialog.getByRole("button", { name: "Discard" });

    await act(async () => {
      confirm.click();
      confirm.click();
    });
    await waitFor(() => expect(action).toHaveBeenCalled());
    await act(async () => answer.resolve(SUCCESS));

    await untilClosed();
    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });
});

describe("the field of a reason", () => {
  it("is marked as required when the reason is required", async () => {
    const { user } = renderActions();

    const dialog = await openDialog(user, "Cancel request");

    expect(dialog.getByRole("textbox", { name: /^Reason/ })).toBeRequired();
    expect(dialog.getByText("Reason")).toHaveTextContent(/^Reason\s*\*$/);
  });

  it("is not marked when the reason is optional", async () => {
    const { user } = renderActions();

    const dialog = await openDialog(user, "Return to author");

    expect(dialog.getByRole("textbox", { name: /^Reason/ })).not.toBeRequired();
    expect(dialog.getByText("Reason")).toHaveTextContent(/^Reason$/);
  });
});

describe("the confirm button", () => {
  it.each(["Cancel request", "Discard"])(
    "is destructive for the destructive transition %s",
    async (label) => {
      const { user } = renderActions();

      const dialog = await openDialog(user, label);

      const confirm = dialog.getByRole("button", { name: label });
      expect(confirm).toHaveClass("bg-destructive");
      expect(confirm).not.toHaveClass("bg-primary");
    },
  );

  it("is a normal one for another transition", async () => {
    const { user } = renderActions();

    const dialog = await openDialog(user, "Return to author");

    const confirm = dialog.getByRole("button", { name: "Return to author" });
    expect(confirm).toHaveClass("bg-primary");
    expect(confirm).not.toHaveClass("bg-destructive");
  });
});

describe("a transition with an optional reason", () => {
  it("is sent without a reason key when the field is empty", async () => {
    const { user, action } = renderActions();

    const dialog = await openDialog(user, "Return to author");
    expect(
      dialog.getByRole("textbox", { name: /^Reason/ }),
    ).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
    await user.click(dialog.getByRole("button", { name: "Return to author" }));

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ recordId: RECORD_ID, transition: "return", from: "submitted" }],
    ]);
  });

  it("is sent with the reason that was entered", async () => {
    const { user, action } = renderActions();

    const dialog = await openDialog(user, "Return to author");
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Add the invoice",
    );
    await user.click(dialog.getByRole("button", { name: "Return to author" }));

    await untilClosed();
    expect(action.mock.calls[0]?.[0]).toStrictEqual({
      recordId: RECORD_ID,
      transition: "return",
      from: "submitted",
      reason: "Add the invoice",
    });
  });
});

describe("a destructive transition without a reason", () => {
  it("asks for a confirmation without a field", async () => {
    const { user, action } = renderActions();

    const dialog = await openDialog(user, "Discard");
    expect(dialog.queryByRole("textbox")).toBeNull();
    expect(action).not.toHaveBeenCalled();
    await user.click(dialog.getByRole("button", { name: "Discard" }));

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ recordId: RECORD_ID, transition: "discard", from: "submitted" }],
    ]);
  });
});

describe("a dialog that is closed", () => {
  it.each(["Go back", "Escape"])(
    "with %s sends nothing, gives the focus back and forgets the text",
    async (way) => {
      const { user, action } = renderActions();
      const first = await openDialog(user, "Cancel request");
      await user.type(
        first.getByRole("textbox", { name: /^Reason/ }),
        "Duplicate",
      );

      if (way === "Go back") {
        await user.click(first.getByRole("button", { name: "Go back" }));
      } else {
        await user.keyboard("{Escape}");
      }

      await untilClosed();
      await expectFocusToSettleOn(() => menuButton());
      expect(action).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
      const second = await openDialog(user, "Return to author");
      expect(second.getByRole("textbox", { name: /^Reason/ })).toHaveValue("");
    },
  );
});

describe("the buttons of the dialog", () => {
  it.each([
    ["en", "Change status", "Cancel request", "Go back"],
    ["en", "Change status", "Discard", "Go back"],
    ["pl", "Zmień status", "Cancel request", "Wróć"],
    ["pl", "Zmień status", "Discard", "Wróć"],
  ] as const)(
    "in %s after %s and %s include %s and no plain Cancel",
    async (locale, menu, label, back) => {
      const { user } = renderActions({ locale });
      await choose(user, label, menu);

      const dialog = within(await screen.findByRole("dialog", { name: label }));

      expect(dialog.getByRole("button", { name: back })).toBeEnabled();
      expect(dialog.getByRole("button", { name: label })).toBeEnabled();
      expect(
        dialog.queryByRole("button", { name: /^(Cancel|Anuluj)$/ }),
      ).toBeNull();
    },
  );
});

describe("a dialog that is opened again and again", () => {
  it("is empty each time for the same transition", async () => {
    const { user } = renderActions();
    const first = await openDialog(user, "Cancel request");
    await user.type(first.getByRole("textbox", { name: /^Reason/ }), "First");
    await user.keyboard("{Escape}");
    await untilClosed();

    const second = await openDialog(user, "Cancel request");
    const secondField = second.getByRole("textbox", { name: /^Reason/ });
    expect(secondField).toHaveValue("");
    await user.type(secondField, "Second");
    await user.keyboard("{Escape}");
    await untilClosed();

    const third = await openDialog(user, "Cancel request");
    expect(third.getByRole("textbox", { name: /^Reason/ })).toHaveValue("");
  });
});

describe("a dialog whose transition is running", () => {
  it("stays open after Escape and keeps the text for another try", async () => {
    const { user, action } = renderActions();
    const answer = Promise.withResolvers<OperationResult<StatusTransition>>();
    action.mockReturnValue(answer.promise);
    const dialog = await openDialog(user, "Cancel request");
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );
    await user.click(dialog.getByRole("button", { name: "Cancel request" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));

    await user.keyboard("{Escape}");
    await act(async () => answer.reject(new TypeError("Failed to fetch")));

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("textbox", { name: /^Reason/ })).toHaveValue(
      "Duplicate",
    );
    await user.keyboard("{Escape}");
    await untilClosed();
  });
});

describe("a transition with a reason in service mode", () => {
  it("keeps the text after Cancel and sends it after the confirmation", async () => {
    const { user, action } = renderActions({ serviceMode: true });
    const dialog = await openDialog(user, "Cancel request");
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );
    await user.click(dialog.getByRole("button", { name: "Cancel request" }));
    await answerServiceMode(user, "Cancel");

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(action).not.toHaveBeenCalled();
    expect(await screen.findByRole("textbox", { name: /^Reason/ })).toHaveValue(
      "Duplicate",
    );

    await user.click(screen.getByRole("button", { name: "Cancel request" }));
    await answerServiceMode(user, "Change");

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [
        { ...CANCEL_INPUT, reason: "Duplicate" },
        { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
      ],
    ]);
  });
});

describe("a dialog whose page shows another record in the meantime", () => {
  it("changes the record it was opened for", async () => {
    const { user, action, showRecord } = renderActions();
    const dialog = await openDialog(user, "Cancel request");
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );

    showRecord("01a27925-0900-7000-8000-000000000002");
    await user.click(screen.getByRole("button", { name: "Cancel request" }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0]?.[0]).toStrictEqual({
      recordId: "01a27925-0900-7000-8000-000000000001",
      transition: "cancel",
      from: "submitted",
      reason: "Duplicate",
    });
  });
});

describe("a refusal after a reason was entered", () => {
  it.each([
    "workflows.status-changed",
    "workflows.transition-not-allowed",
    "workflows.record-not-found",
    "core.denied",
    "core.impersonation-blocked",
  ])("closes the dialog for %s, where a retry cannot help", async (code) => {
    const { user, action, onChanged } = renderActions();
    action.mockResolvedValue(refusal(code, "Refused by the server"));
    const dialog = await openDialog(user, "Cancel request");
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );

    await user.click(dialog.getByRole("button", { name: "Cancel request" }));

    await untilClosed();
    expect(toast.error.mock.calls).toEqual([["Refused by the server"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(onChanged).not.toHaveBeenCalled();
    await expectFocusToSettleOn(() => menuButton());
  });

  it.each([
    "workflows.reason-required",
    "core.service-mode-confirmation-required",
    "requests.transition-failed",
    undefined,
  ])("keeps the dialog and its text for the code %s", async (code) => {
    const { user, action, onChanged } = renderActions();
    action.mockResolvedValueOnce(refusal(code, "Refused by the server"));
    const dialog = await openDialog(user, "Cancel request");
    await user.type(
      dialog.getByRole("textbox", { name: /^Reason/ }),
      "Duplicate",
    );
    await user.click(dialog.getByRole("button", { name: "Cancel request" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(toast.error.mock.calls).toEqual([["Refused by the server"]]);
    expect(onChanged).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        isOff(screen.getByRole("button", { name: "Cancel request" })),
      ).toBe(false),
    );
    expect(screen.getByRole("textbox", { name: /^Reason/ })).toHaveValue(
      "Duplicate",
    );

    await user.click(screen.getByRole("button", { name: "Cancel request" }));

    await untilClosed();
    expect(action.mock.calls).toStrictEqual([
      [{ ...CANCEL_INPUT, reason: "Duplicate" }],
      [{ ...CANCEL_INPUT, reason: "Duplicate" }],
    ]);
    expect(toast.success.mock.calls).toEqual([["Status changed"]]);
  });
});

describe("a transition with a reason that fails", () => {
  it("shows the text of the answer and refreshes once", async () => {
    const { user, action, onChanged } = renderActions();
    action.mockResolvedValue({
      success: false,
      code: "workflows.status-changed",
      error: "The status has changed in the meantime. Check it and try again",
    });
    const dialog = await openDialog(user, "Discard");

    await user.click(dialog.getByRole("button", { name: "Discard" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(toast.error.mock.calls).toEqual([
      ["The status has changed in the meantime. Check it and try again"],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("says that the connection was lost", async () => {
    const { user, action } = renderActions();
    action.mockRejectedValue(new TypeError("Failed to fetch"));
    const dialog = await openDialog(user, "Discard");

    await user.click(dialog.getByRole("button", { name: "Discard" }));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
  });
});
