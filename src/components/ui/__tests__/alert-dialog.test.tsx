import { render, screen } from "@testing-library/react";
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
