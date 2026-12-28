import { fireEvent, waitFor } from "@testing-library/react";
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
  afterAWhile,
  ALREADY_ARCHIVED,
  openReasonDialog,
  reasonField,
  RECORD_ID,
  renderArchive,
  type User,
} from "./archive-buttons-fixture";

let finishAnimations: () => void;

beforeEach(() => {
  finishAnimations = neverFinishAnimations();
});

afterEach(() => {
  finishAnimations();
});

async function openWithReason(user: User) {
  const dialog = await openReasonDialog(user);
  await user.type(reasonField(), "Duplicate");
  return {
    archive: dialog.getByRole("button", { name: "Archive" }),
    cancel: dialog.getByRole("button", { name: "Cancel" }),
  };
}

async function untilItFadesOut(content: HTMLElement): Promise<void> {
  await waitFor(() =>
    expect(content.closest("[role=dialog]")).toHaveAttribute("data-closed"),
  );
  await afterAWhile();
  expect(content).toBeInTheDocument();
}

describe("the dialog that asks for a reason, while it fades out", () => {
  it.each(["Cancel", "Escape"])(
    "archives nothing when Archive is activated after %s",
    async (way) => {
      const { user, action } = renderArchive({ reason: "required" });
      const { archive, cancel } = await openWithReason(user);
      if (way === "Cancel") {
        await user.click(cancel);
      } else {
        await user.keyboard("{Escape}");
      }
      await untilItFadesOut(archive);

      fireEvent.click(archive);
      await afterAWhile();

      expect(action).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
    },
  );

  it("does not archive a second time after a success", async () => {
    const { user, action } = renderArchive({ reason: "optional" });
    const { archive } = await openWithReason(user);
    fireEvent.click(archive);
    await untilItFadesOut(archive);

    fireEvent.click(archive);
    await afterAWhile();

    expect(action.mock.calls).toStrictEqual([
      [{ recordId: RECORD_ID, reason: "Duplicate" }],
    ]);
    expect(toast.success.mock.calls).toEqual([["Archived"]]);
  });

  it("does not try again after a refusal that closed it", async () => {
    const { user, action } = renderArchive({ reason: "optional" });
    action.mockResolvedValue(ALREADY_ARCHIVED);
    const { archive } = await openWithReason(user);
    fireEvent.click(archive);
    await untilItFadesOut(archive);

    fireEvent.click(archive);
    await afterAWhile();

    expect(action).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it.each(["archives", "cancels"])(
    "does not let the browser send the form after the person %s",
    async (what) => {
      const { user, action } = renderArchive({ reason: "optional" });
      const { archive, cancel } = await openWithReason(user);
      fireEvent.click(what === "archives" ? archive : cancel);
      await untilItFadesOut(archive);
      const callsBefore = action.mock.calls.length;

      const isLeftToTheBrowser = fireEvent.submit(archive.closest("form")!);
      await afterAWhile();

      expect(isLeftToTheBrowser).toBe(false);
      expect(action).toHaveBeenCalledTimes(callsBefore);
    },
  );
});
