import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
} from "../alert-dialog";

function openWith(props: { className?: string; size?: "default" | "sm" }) {
  render(
    <AlertDialog open>
      <AlertDialogContent {...props}>
        <AlertDialogTitle>Title</AlertDialogTitle>
      </AlertDialogContent>
    </AlertDialog>,
  );
  return screen.getByRole("alertdialog", { name: "Title" });
}

describe("AlertDialogContent that is higher than the screen", () => {
  it.each(["default", "sm"] as const)(
    "ends before the edge of the screen and scrolls in the size %s",
    (size) => {
      expect(openWith({ size })).toHaveClass(
        "max-h-[max(min(12rem,100dvh-2rem),100dvh-2rem-var(--gato-devtools-height,0px))]",
        "overflow-y-auto",
        "scroll-py-2",
      );
    },
  );

  it("follows the height and the overflow of the caller", () => {
    const dialog = openWith({
      className: "max-h-40 scroll-py-6 overflow-y-hidden",
    });

    expect(dialog).toHaveClass("max-h-40", "overflow-y-hidden", "scroll-py-6");
    expect(dialog).not.toHaveClass(
      "max-h-[max(min(12rem,100dvh-2rem),100dvh-2rem-var(--gato-devtools-height,0px))]",
    );
    expect(dialog).not.toHaveClass("overflow-y-auto");
    expect(dialog).not.toHaveClass("scroll-py-2");
  });
});

describe("AlertDialogContent above the open dev console", () => {
  it("is centred in the space that the console leaves, and in the whole screen without it", () => {
    const popup = openWith({});

    expect(popup).toHaveClass(
      "fixed",
      "left-1/2",
      "-translate-x-1/2",
      "-translate-y-1/2",
      "top-[calc(50%-var(--gato-devtools-height,0px)/2)]",
    );
    expect(popup).not.toHaveClass("top-1/2");
  });

  it("sets no position or height of its own in the style attribute", () => {
    const popup = openWith({});

    expect(popup.style.top).toBe("");
    expect(popup.style.maxHeight).toBe("");
  });
});

describe("a press on the overlay of an alert dialog", () => {
  function Question() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <input aria-label="Behind" />
        <AlertDialog open={open} onOpenChange={setOpen}>
          <AlertDialogContent>
            <AlertDialogTitle>Title</AlertDialogTitle>
            <button type="button">Cancel</button>
            <button type="button" onClick={() => setOpen(false)}>
              Delete
            </button>
          </AlertDialogContent>
        </AlertDialog>
      </>
    );
  }

  function overlay(): HTMLElement {
    const element = document.querySelector<HTMLElement>(
      '[data-slot="alert-dialog-overlay"]',
    );
    if (element === null) {
      throw new Error("the alert dialog has no overlay");
    }
    return element;
  }

  it.each([
    ["left", "[MouseLeft>]", "[/MouseLeft]"],
    ["right", "[MouseRight>]", "[/MouseRight]"],
  ])(
    "with the %s button leaves the focus on the button that had it",
    async (_button, down, up) => {
      const user = userEvent.setup();
      render(<Question />);
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus(),
      );
      await user.tab();
      const remove = screen.getByRole("button", { name: "Delete" });
      expect(remove).toHaveFocus();

      await user.pointer({ keys: down, target: overlay() });
      expect(remove).toHaveFocus();
      await user.pointer({ keys: up, target: overlay() });
      expect(remove).toHaveFocus();
      expect(
        screen.getByRole("alertdialog", { name: "Title" }),
      ).toHaveAttribute("data-open");

      await user.keyboard("{Enter}");
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    },
  );
});
