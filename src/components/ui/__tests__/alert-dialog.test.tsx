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
        "max-h-[calc(100dvh-2rem)]",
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
    expect(dialog).not.toHaveClass("max-h-[calc(100dvh-2rem)]");
    expect(dialog).not.toHaveClass("overflow-y-auto");
    expect(dialog).not.toHaveClass("scroll-py-2");
  });
});
