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
vi.mock("server-only", () => {
  throw new Error("the button reached server-only code");
});
vi.mock("@/shared/lib/prisma", () => {
  throw new Error("the button reached the database");
});

import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import {
  afterAWhile,
  answerLater,
  answerServiceMode,
  button,
  isOff,
  NOT_ARCHIVED,
  ORGANIZATION_ID,
  RECORD_ID,
  renderRestore,
  SUCCESS,
  untilNoDialog,
} from "./archive-buttons-fixture";

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

describe("a restore", () => {
  it.each([
    ["en", "Restore", "Restored"],
    ["pl", "Przywróć", "Przywrócono"],
  ] as const)(
    "asks nothing, says it worked and refreshes in %s",
    async (locale, restore, restored) => {
      const { user, action, onChanged } = renderRestore({ locale });

      await user.click(button(restore));

      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(action.mock.calls).toStrictEqual([[{ recordId: RECORD_ID }]]);
      expect(toast.success.mock.calls).toEqual([[restored]]);
      expect(toast.error).not.toHaveBeenCalled();
      expect(onChanged).toHaveBeenCalledTimes(1);
      await expectFocusToSettleOn(() => button(restore));
    },
  );

  it("needs no data in the answer and nobody who listens", async () => {
    const { user, action } = renderRestore({ listens: false });
    action.mockResolvedValue({ success: true });

    await user.click(button("Restore"));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(toast.success.mock.calls).toEqual([["Restored"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("runs once for a double click, and the button is off until it ends", async () => {
    const { user, action } = renderRestore();
    const { answer } = answerLater(action);

    await user.dblClick(button("Restore"));
    await waitFor(() => expect(action).toHaveBeenCalled());

    expect(isOff(button("Restore"))).toBe(true);
    await answer(SUCCESS);

    await waitFor(() => expect(isOff(button("Restore"))).toBe(false));
    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
    await expectFocusToSettleOn(() => button("Restore"));
  });

  it("runs once for two activations before the page can react", async () => {
    const { action } = renderRestore();
    const { answer } = answerLater(action);

    await act(async () => {
      const restore = button("Restore");
      restore.click();
      restore.click();
    });
    await answer(SUCCESS);

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(action).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("a restore that fails", () => {
  it("says that the record is not archived and refreshes", async () => {
    const { user, action, onChanged } = renderRestore();
    action.mockResolvedValue(NOT_ARCHIVED);

    await user.click(button("Restore"));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(toast.error.mock.calls).toEqual([["This record is not archived"]]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    await expectFocusToSettleOn(() => button("Restore"));
  });

  it("shows a general text when the answer has none", async () => {
    const { user, action } = renderRestore();
    action.mockResolvedValue({ success: false });

    await user.click(button("Restore"));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Something went wrong. Please try again."],
      ]),
    );
  });

  it("can be repeated after a lost connection", async () => {
    const { user, action, onChanged } = renderRestore();
    action.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await user.click(button("Restore"));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    await expectFocusToSettleOn(() => button("Restore"));
    expect(isOff(button("Restore"))).toBe(false);

    await user.click(button("Restore"));

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Restored"]]),
    );
    expect(action).toHaveBeenCalledTimes(2);
  });
});

describe("a restore in service mode", () => {
  it("waits for the confirmation and passes it on", async () => {
    const { user, action } = renderRestore({ serviceMode: true });

    await user.click(button("Restore"));
    await screen.findByRole("alertdialog", { name: "Service mode" });
    expect(action).not.toHaveBeenCalled();
    await answerServiceMode(user, "Change");

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Restored"]]),
    );
    expect(action.mock.calls).toStrictEqual([
      [
        { recordId: RECORD_ID },
        { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
      ],
    ]);
    await untilNoDialog();
    await expectFocusToSettleOn(() => button("Restore"));
  });

  it("does nothing after Cancel, and the button can be used again", async () => {
    const { user, action, onChanged } = renderRestore({ serviceMode: true });
    await user.click(button("Restore"));

    await answerServiceMode(user, "Cancel");

    await untilNoDialog();
    await expectFocusToSettleOn(() => button("Restore"));
    await afterAWhile();
    expect(isOff(button("Restore"))).toBe(false);
    expect(action).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("the name of the restore button", () => {
  it.each([
    ["en", "REQ/1/01/2027", "Restore", "Restore: REQ/1/01/2027"],
    ["pl", "REQ/1/01/2027", "Przywróć", "Przywróć: REQ/1/01/2027"],
    ["en", "{REQ} <b>1</b>", "Restore", "Restore: {REQ} <b>1</b>"],
    ["en", undefined, "Restore", "Restore"],
  ] as const)(
    "in %s with the label %s",
    (locale, recordLabel, visible, name) => {
      renderRestore({ locale, recordLabel });

      expect(screen.getByRole("button")).toHaveAccessibleName(name);
      expect(screen.getByRole("button").textContent).toBe(visible);
    },
  );
});
