import { act, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { toast } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast }));

import { neverFinishAnimations } from "@/test/slow-animations";
import {
  openDialog,
  RECORD_ID,
  renderActions,
} from "./transition-actions-fixture";

let finishAnimations: () => void;

beforeEach(() => {
  finishAnimations = neverFinishAnimations();
});

afterEach(() => {
  finishAnimations();
});

type User = ReturnType<typeof renderActions>["user"];

async function afterAWhile(): Promise<void> {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
}

async function openWithReason(user: User) {
  const dialog = await openDialog(user, "Cancel request");
  await user.type(dialog.getByRole("textbox", { name: /^Reason/ }), "Late");
  return {
    confirm: dialog.getByRole("button", { name: "Cancel request" }),
    goBack: dialog.getByRole("button", { name: "Go back" }),
  };
}

async function untilItFadesOut(content: HTMLElement): Promise<void> {
  await waitFor(() =>
    expect(content.closest("[role=dialog]")).toHaveAttribute("data-closed"),
  );
  await afterAWhile();
  expect(content).toBeInTheDocument();
}

describe("the dialog of a transition, while it fades out", () => {
  it.each(["Go back", "Escape"])(
    "changes nothing when the transition is confirmed after %s",
    async (way) => {
      const { user, action } = renderActions();
      const { confirm, goBack } = await openWithReason(user);
      if (way === "Go back") {
        await user.click(goBack);
      } else {
        await user.keyboard("{Escape}");
      }
      await untilItFadesOut(confirm);

      fireEvent.click(confirm);
      await afterAWhile();

      expect(action).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
    },
  );

  it("does not run the transition a second time after a success", async () => {
    const { user, action } = renderActions();
    const { confirm } = await openWithReason(user);
    fireEvent.click(confirm);
    await untilItFadesOut(confirm);

    fireEvent.click(confirm);
    await afterAWhile();

    expect(action.mock.calls).toStrictEqual([
      [
        {
          recordId: RECORD_ID,
          transition: "cancel",
          from: "submitted",
          reason: "Late",
        },
      ],
    ]);
    expect(toast.success.mock.calls).toEqual([["Status changed"]]);
  });

  it("does not run a transition without a reason a second time", async () => {
    const { user, action } = renderActions();
    const dialog = await openDialog(user, "Discard");
    const confirm = dialog.getByRole("button", { name: "Discard" });
    fireEvent.click(confirm);
    await untilItFadesOut(confirm);

    fireEvent.click(confirm);
    await afterAWhile();

    expect(action).toHaveBeenCalledTimes(1);
  });

  it.each(["confirms", "goes back"])(
    "does not let the browser send the form after the person %s",
    async (what) => {
      const { user, action } = renderActions();
      const { confirm, goBack } = await openWithReason(user);
      fireEvent.click(what === "confirms" ? confirm : goBack);
      await untilItFadesOut(confirm);
      const callsBefore = action.mock.calls.length;

      const isLeftToTheBrowser = fireEvent.submit(confirm.closest("form")!);
      await afterAWhile();

      expect(isLeftToTheBrowser).toBe(false);
      expect(action).toHaveBeenCalledTimes(callsBefore);
    },
  );
});
