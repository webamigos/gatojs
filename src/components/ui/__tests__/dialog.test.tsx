import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "../dialog";

function inLocale(locale: "pl" | "en", ui: React.ReactElement) {
  return render(
    <TestIntlProvider
      locale={locale}
      messages={locale === "pl" ? corePl : coreEn}
    >
      {ui}
    </TestIntlProvider>,
  );
}

function OpenDialog({
  closeButtonInContent,
  closeButtonInFooter,
}: {
  closeButtonInContent: boolean;
  closeButtonInFooter: boolean;
}) {
  return (
    <Dialog open>
      <DialogContent showCloseButton={closeButtonInContent}>
        <DialogTitle>Title</DialogTitle>
        <DialogDescription>Description</DialogDescription>
        <DialogFooter showCloseButton={closeButtonInFooter} />
      </DialogContent>
    </Dialog>
  );
}

describe("DialogContent close button", () => {
  it("is named Close in en", () => {
    inLocale(
      "en",
      <OpenDialog closeButtonInContent closeButtonInFooter={false} />,
    );

    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("is named Zamknij in pl", () => {
    inLocale(
      "pl",
      <OpenDialog closeButtonInContent closeButtonInFooter={false} />,
    );

    expect(screen.getByRole("button", { name: "Zamknij" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });
});

describe("DialogContent that is higher than the screen", () => {
  function openWith(className?: string): HTMLElement {
    inLocale(
      "en",
      <Dialog open>
        <DialogContent className={className}>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    return screen.getByRole("dialog", { name: "Title" });
  }

  it("ends before the edge of the screen and scrolls", () => {
    expect(openWith()).toHaveClass(
      "max-h-[max(min(12rem,100dvh-2rem),100dvh-2rem-var(--gato-devtools-height,0px))]",
      "overflow-y-auto",
      "scroll-py-2",
    );
  });

  it("follows the height and the overflow of the caller", () => {
    const dialog = openWith("max-h-40 scroll-py-6 overflow-y-hidden");

    expect(dialog).toHaveClass("max-h-40", "overflow-y-hidden", "scroll-py-6");
    expect(dialog).not.toHaveClass(
      "max-h-[max(min(12rem,100dvh-2rem),100dvh-2rem-var(--gato-devtools-height,0px))]",
    );
    expect(dialog).not.toHaveClass("overflow-y-auto");
    expect(dialog).not.toHaveClass("scroll-py-2");
  });
});

describe("DialogFooter close button", () => {
  it("says Close in en", () => {
    inLocale(
      "en",
      <OpenDialog closeButtonInContent={false} closeButtonInFooter />,
    );

    expect(screen.getByRole("button", { name: "Close" })).toHaveTextContent(
      "Close",
    );
  });

  it("says Zamknij in pl", () => {
    inLocale(
      "pl",
      <OpenDialog closeButtonInContent={false} closeButtonInFooter />,
    );

    expect(screen.getByRole("button", { name: "Zamknij" })).toHaveTextContent(
      "Zamknij",
    );
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });
});

describe("DialogContent above the open dev console", () => {
  it("is centred in the space that the console leaves, and in the whole screen without it", () => {
    inLocale(
      "en",
      <OpenDialog closeButtonInContent={false} closeButtonInFooter={false} />,
    );
    const popup = screen.getByRole("dialog", { name: "Title" });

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
    inLocale(
      "en",
      <OpenDialog closeButtonInContent={false} closeButtonInFooter={false} />,
    );
    const popup = screen.getByRole("dialog", { name: "Title" });

    expect(popup.style.top).toBe("");
    expect(popup.style.maxHeight).toBe("");
  });
});
