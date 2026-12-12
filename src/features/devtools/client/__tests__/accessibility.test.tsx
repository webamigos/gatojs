import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DevConsole } from "../dev-console";
import {
  consoleButton,
  installConsoleEnvironment,
  openByClick,
  pressShortcut,
  region,
  releaseCapture,
  seedSettings,
} from "./console-test-kit";

vi.mock("@/devtools.generated", () => ({ moduleDevtoolsTabs: [] }));

installConsoleEnvironment();

afterEach(() => {
  releaseCapture.mockReset();
});

const mount = () => render(<DevConsole targetEnv="local" locale="en" />);

const mountOpen = (activeTab = "commands") => {
  seedSettings({ open: true, height: 300, activeTab });
  return mount();
};

const tab = (name: string) => screen.getByRole("tab", { name });

const press = (name: string, key: string) => {
  tab(name).focus();
  return fireEvent.keyDown(tab(name), { key });
};

const expectSelectedAndFocused = (name: string) => {
  expect(tab(name).getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(tab(name));
  expect(
    screen
      .getAllByRole("tab")
      .filter(
        (candidate) => candidate.getAttribute("aria-selected") === "true",
      ),
  ).toHaveLength(1);
};

describe("tablist keyboard navigation", () => {
  it("moves to the next tab on ArrowRight", () => {
    mountOpen();

    const notPrevented = press("Commands", "ArrowRight");

    expect(notPrevented).toBe(false);
    expectSelectedAndFocused("Events");
  });

  it("moves to the previous tab on ArrowLeft", () => {
    mountOpen("logs");

    press("Logs", "ArrowLeft");

    expectSelectedAndFocused("Requests");
  });

  it("wraps from the last tab to the first on ArrowRight", () => {
    mountOpen("settings");

    press("Settings", "ArrowRight");

    expectSelectedAndFocused("Commands");
  });

  it("wraps from the first tab to the last on ArrowLeft", () => {
    mountOpen("commands");

    press("Commands", "ArrowLeft");

    expectSelectedAndFocused("Settings");
  });

  it("jumps to the first tab on Home", () => {
    mountOpen("logs");

    const notPrevented = press("Logs", "Home");

    expect(notPrevented).toBe(false);
    expectSelectedAndFocused("Commands");
  });

  it("jumps to the last tab on End", () => {
    mountOpen("logs");

    const notPrevented = press("Logs", "End");

    expect(notPrevented).toBe(false);
    expectSelectedAndFocused("Settings");
  });

  it("reaches the settings tab with the keyboard alone", () => {
    mountOpen("slots");

    press("Slots", "ArrowRight");

    expectSelectedAndFocused("Settings");
    expect(screen.getByLabelText("Keyboard shortcut")).toBeInTheDocument();
  });

  it("leaves other keys alone", () => {
    mountOpen();

    const notPrevented = press("Commands", "a");

    expect(notPrevented).toBe(true);
    expectSelectedAndFocused("Commands");
  });

  it("keeps one tab in the tab order after moving", () => {
    mountOpen();

    press("Commands", "ArrowRight");

    expect(
      screen
        .getAllByRole("tab")
        .filter((candidate) => candidate.getAttribute("tabindex") === "0")
        .map((candidate) => candidate.textContent),
    ).toEqual(["Events"]);
  });
});

describe("focus when opening", () => {
  it("moves into the panel onto the selected tab after a click", () => {
    const { container } = mount();

    openByClick(container);

    expect(document.activeElement).toBe(tab("Commands"));
  });

  it("does not take focus when restored open on page load", () => {
    mountOpen("logs");

    expect(document.activeElement).toBe(document.body);
    expect(tab("Logs").getAttribute("aria-selected")).toBe("true");
  });

  it("closes on Escape right after opening with a click", () => {
    const { container } = mount();
    openByClick(container);

    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });

    expect(region()).toBeNull();
  });
});

describe("focus after the first open", () => {
  it("stays in the shortcut field when the tab changes without the keyboard", () => {
    mount();
    pressShortcut();
    expect(document.activeElement).toBe(tab("Commands"));
    fireEvent.click(tab("Settings"));
    const field = screen.getByLabelText("Keyboard shortcut");
    field.focus();

    fireEvent.click(tab("Events"));
    expect(document.activeElement).not.toBe(tab("Events"));
    field.focus();
    fireEvent.click(tab("Settings"));

    expect(document.activeElement).not.toBe(tab("Settings"));
  });

  it("focuses the selected tab again on the next user open", () => {
    mount();
    pressShortcut();
    fireEvent.click(tab("Events"));
    pressShortcut(document.activeElement as Element);
    expect(region()).toBeNull();

    pressShortcut();

    expect(document.activeElement).toBe(tab("Events"));
  });
});

describe("focus when closing", () => {
  it("returns to the floating button after Escape", () => {
    const { container } = mount();
    openByClick(container);

    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });

    expect(document.activeElement).toBe(consoleButton(container));
  });

  it("returns to the floating button after the close button", () => {
    const { container } = mount();
    openByClick(container);

    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    expect(document.activeElement).toBe(consoleButton(container));
  });

  it("returns to the floating button after the shortcut", () => {
    const { container } = mount();
    openByClick(container);

    pressShortcut(document.activeElement as Element);

    expect(region()).toBeNull();
    expect(document.activeElement).toBe(consoleButton(container));
  });

  it("returns to the element focused before a shortcut opened it", () => {
    render(
      <>
        <button type="button">outside action</button>
        <DevConsole targetEnv="local" locale="en" />
      </>,
    );
    const outside = screen.getByRole("button", { name: "outside action" });
    outside.focus();

    pressShortcut(outside);
    expect(document.activeElement).toBe(tab("Commands"));
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });

    expect(region()).toBeNull();
    expect(document.activeElement).toBe(outside);
  });

  it("falls back to the floating button when nothing was focused", () => {
    const { container } = mount();

    pressShortcut();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });

    expect(document.activeElement).toBe(consoleButton(container));
  });
});

describe("lost pointer capture", () => {
  const loseCapture = () => {
    Element.prototype.hasPointerCapture = vi.fn(() => false);
    releaseCapture.mockImplementation(() => {
      throw new DOMException("no capture", "NotFoundError");
    });
  };

  const collectErrors = () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };
    window.addEventListener("error", onError);
    return {
      errors,
      stop: () => window.removeEventListener("error", onError),
    };
  };

  it.each(["pointerUp", "pointerCancel"] as const)(
    "does not throw on %s of the resize handle",
    (kind) => {
      mountOpen();
      const handle = screen.getByRole("separator");
      fireEvent.pointerDown(handle, { clientY: 600, pointerId: 3 });
      loseCapture();
      const { errors, stop } = collectErrors();

      fireEvent[kind](handle, { clientY: 600, pointerId: 3 });
      stop();

      expect(errors).toEqual([]);
      fireEvent.pointerMove(handle, { clientY: 200, pointerId: 3 });
      expect(region()?.style.height).toBe("300px");
    },
  );

  it.each(["pointerUp", "pointerCancel"] as const)(
    "does not throw on %s of the floating button",
    (kind) => {
      seedSettings({ open: false });
      const { container } = mount();
      const button = consoleButton(container) as HTMLElement;
      fireEvent.pointerDown(button, { clientY: 800, pointerId: 3 });
      loseCapture();
      const { errors, stop } = collectErrors();

      fireEvent[kind](button, { clientY: 800, pointerId: 3 });
      stop();

      expect(errors).toEqual([]);
      fireEvent.pointerMove(button, { clientY: 300, pointerId: 3 });
      expect(button.style.bottom).toBe("16px");
    },
  );
});
