import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DevConsole } from "../dev-console";
import {
  installConsoleEnvironment,
  openByClick,
  pressShortcut,
  region,
  seedSettings,
  storedSettings,
} from "./console-test-kit";

installConsoleEnvironment();

afterEach(() => {
  vi.restoreAllMocks();
});

const mount = () => render(<DevConsole targetEnv="local" locale="en" />);

describe("persistence across remounts", () => {
  it("keeps the active tab", () => {
    const first = mount();
    openByClick(first.container);
    fireEvent.click(screen.getByRole("tab", { name: "Events" }));
    first.unmount();

    mount();

    expect(region()).not.toBeNull();
    expect(
      screen.getByRole("tab", { name: "Events" }).getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("writes the whole state under the storage key on open", () => {
    const { container } = mount();

    openByClick(container);

    expect(storedSettings()).toEqual({
      open: true,
      height: 297,
      maximized: false,
      activeTab: "commands",
      shortcut: "Alt+Shift+G",
      thisPageOnly: false,
      buttonOffset: 16,
      hideButton: false,
    });
  });

  it("keeps the button offset, shortcut and page filter", () => {
    seedSettings({
      buttonOffset: 140,
      shortcut: "Ctrl+Shift+K",
      thisPageOnly: true,
    });
    const first = mount();
    first.unmount();

    const second = mount();

    expect(
      second.container.querySelector<HTMLElement>(
        "button[data-gato-devtools-button]",
      )?.style.bottom,
    ).toBe("140px");
    pressShortcut(document.body, {
      ctrlKey: true,
      shiftKey: true,
      code: "KeyK",
    });
    expect(region()).not.toBeNull();
    expect(storedSettings()).toMatchObject({
      buttonOffset: 140,
      shortcut: "Ctrl+Shift+K",
      thisPageOnly: true,
    });
  });
});

describe("keyboard shortcut", () => {
  it("prevents the browser default when it matches", () => {
    mount();

    expect(pressShortcut()).toBe(false);
  });

  it("leaves other keys alone", () => {
    mount();

    expect(pressShortcut(document.body, { code: "KeyG" })).toBe(true);
    expect(region()).toBeNull();
  });

  it("does not prevent the default inside an input", () => {
    render(
      <>
        <input aria-label="field" />
        <DevConsole targetEnv="local" locale="en" />
      </>,
    );

    expect(pressShortcut(screen.getByLabelText("field"))).toBe(true);
  });

  it("opens with a stored custom shortcut and ignores the default one", () => {
    seedSettings({ shortcut: "Alt+1" });
    mount();

    pressShortcut();
    expect(region()).toBeNull();

    pressShortcut(document.body, { altKey: true, code: "Digit1" });
    expect(region()).not.toBeNull();
  });

  it("removes its listener on unmount", () => {
    const added: EventListenerOrEventListenerObject[] = [];
    const removed: EventListenerOrEventListenerObject[] = [];
    const realAdd = window.addEventListener.bind(window);
    const realRemove = window.removeEventListener.bind(window);
    vi.spyOn(window, "addEventListener").mockImplementation(
      (type: string, listener: unknown, options?: unknown) => {
        if (type === "keydown") {
          added.push(listener as EventListener);
        }
        realAdd(type, listener as EventListener, options as boolean);
      },
    );
    vi.spyOn(window, "removeEventListener").mockImplementation(
      (type: string, listener: unknown, options?: unknown) => {
        if (type === "keydown") {
          removed.push(listener as EventListener);
        }
        realRemove(type, listener as EventListener, options as boolean);
      },
    );

    const { unmount } = mount();
    expect(added.length).toBeGreaterThan(0);
    unmount();

    expect(removed).toEqual(expect.arrayContaining(added));
    pressShortcut();
    expect(region()).toBeNull();
  });
});

describe("first mount does not overwrite stored settings", () => {
  const stored = { open: true, height: 412, activeTab: "events" };

  it("restores the stored panel under StrictMode", () => {
    seedSettings(stored);

    render(
      <StrictMode>
        <DevConsole targetEnv="local" locale="en" />
      </StrictMode>,
    );

    expect(region()?.style.height).toBe("412px");
    expect(
      screen.getByRole("tab", { name: "Events" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(storedSettings()).toMatchObject({
      open: true,
      height: 412,
      activeTab: "events",
    });
  });

  it("never writes defaults over stored settings on a plain first mount", () => {
    seedSettings(stored);
    const writes: string[] = [];
    const realSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      writes.push(value);
      realSetItem.call(this, key, value);
    });

    render(<DevConsole targetEnv="local" locale="en" />);

    expect(region()?.style.height).toBe("412px");
    expect(writes.filter((value) => JSON.parse(value).height !== 412)).toEqual(
      [],
    );
    expect(storedSettings()).toMatchObject({
      open: true,
      height: 412,
      activeTab: "events",
    });
  });

  it("leaves a closed stored state closed under StrictMode", () => {
    seedSettings({ open: false, height: 412, buttonOffset: 140 });

    const { container } = render(
      <StrictMode>
        <DevConsole targetEnv="local" locale="en" />
      </StrictMode>,
    );

    expect(region()).toBeNull();
    expect(storedSettings()).toMatchObject({ height: 412, buttonOffset: 140 });
    expect(
      container.querySelector<HTMLElement>("button[data-gato-devtools-button]")
        ?.style.bottom,
    ).toBe("140px");
  });
});

describe("viewport resize", () => {
  const resizeTo = (height: number) => {
    Object.defineProperty(window, "innerHeight", {
      value: height,
      configurable: true,
      writable: true,
    });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
  };

  it("changes the default height with the viewport", () => {
    const { container } = mount();

    resizeTo(600);
    openByClick(container);

    expect(region()?.style.height).toBe("198px");
  });

  it("removes its resize listener on unmount", () => {
    const added: unknown[] = [];
    const removed: unknown[] = [];
    const realAdd = window.addEventListener.bind(window);
    const realRemove = window.removeEventListener.bind(window);
    vi.spyOn(window, "addEventListener").mockImplementation(
      (type: string, listener: unknown, options?: unknown) => {
        if (type === "resize") {
          added.push(listener);
        }
        realAdd(type, listener as EventListener, options as boolean);
      },
    );
    vi.spyOn(window, "removeEventListener").mockImplementation(
      (type: string, listener: unknown, options?: unknown) => {
        if (type === "resize") {
          removed.push(listener);
        }
        realRemove(type, listener as EventListener, options as boolean);
      },
    );

    const { unmount } = mount();
    expect(added.length).toBeGreaterThan(0);
    unmount();

    expect(removed).toEqual(expect.arrayContaining(added));
  });
});

describe("restored active tab", () => {
  it("is scrolled into view on mount", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    seedSettings({ open: true, activeTab: "settings" });

    mount();

    const settingsTab = screen.getByRole("tab", { name: "Settings" });
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "nearest",
      inline: "nearest",
    });
    expect(scrollIntoView.mock.contexts).toContain(settingsTab);
    expect(scrollIntoView.mock.contexts).not.toContain(
      screen.getByRole("tab", { name: "Commands" }),
    );
  });
});
