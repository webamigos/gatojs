import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DevConsole } from "../dev-console";
import {
  consoleButton,
  installConsoleEnvironment,
  openByClick,
  region,
  seedSettings,
  storedSettings,
} from "./console-test-kit";

installConsoleEnvironment();

const FEATURES = "popup,width=1100,height=640";

type FakePopup = { closed: boolean; focus: ReturnType<typeof vi.fn> };

const popup = (): FakePopup => ({ closed: false, focus: vi.fn() });

const stubOpen = (result: FakePopup | null) => {
  const open = vi.fn(() => result);
  vi.stubGlobal("open", open);
  return open;
};

const mount = (locale: "en" | "pl" = "en") =>
  render(<DevConsole targetEnv="local" locale={locale} />);

const popOutButton = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("pop-out from the docked panel", () => {
  it("opens the pop-out window once, closes the docked panel and marks the button", () => {
    const open = stubOpen(popup());
    const { container } = mount();
    openByClick(container);

    fireEvent.click(popOutButton("Pop out the console"));

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(
      "/en/gato-devtools",
      "gato-devtools",
      FEATURES,
    );
    expect(region()).toBeNull();
    const button = consoleButton(container) as HTMLElement;
    expect(button.getAttribute("data-popped-out")).toBe("true");
    expect(button.getAttribute("title")).toBe(
      "GatoJS dev console is popped out",
    );
  });

  it("uses the unprefixed url for the default locale", () => {
    const open = stubOpen(popup());
    const { container } = mount("pl");
    openByClick(container);

    fireEvent.click(popOutButton("Wyświetl konsolę w osobnym oknie"));

    expect(open).toHaveBeenCalledWith(
      "/gato-devtools",
      "gato-devtools",
      FEATURES,
    );
    expect(
      (consoleButton(container) as HTMLElement).getAttribute("title"),
    ).toBe("Konsola GatoJS jest w osobnym oknie");
  });

  it("calls window.open synchronously inside the click handler", () => {
    const open = stubOpen(popup());
    const { container } = mount();
    openByClick(container);
    const pop = popOutButton("Pop out the console");

    fireEvent.click(pop);

    expect(open).toHaveBeenCalledTimes(1);
  });

  it("shows the blocked message and keeps the panel when the browser blocks the window", () => {
    stubOpen(null);
    const { container } = mount();
    openByClick(container);

    fireEvent.click(popOutButton("Pop out the console"));

    expect(screen.getByText("Pop-up blocked")).toBeTruthy();
    expect(region()).not.toBeNull();
    expect(consoleButton(container)).toBeNull();
  });

  it("shows the blocked message in polish", () => {
    stubOpen(null);
    const { container } = mount("pl");
    openByClick(container);

    fireEvent.click(popOutButton("Wyświetl konsolę w osobnym oknie"));

    expect(screen.getByText("Okno zablokowane")).toBeTruthy();
  });

  it("does not show the blocked message after a successful open", () => {
    stubOpen(popup());
    const { container } = mount();
    openByClick(container);

    fireEvent.click(popOutButton("Pop out the console"));

    expect(screen.queryByText("Pop-up blocked")).toBeNull();
  });

  it("a second click opens with the same name, focuses the window and keeps the panel closed", () => {
    const win = popup();
    const open = stubOpen(win);
    const { container } = mount();
    openByClick(container);
    fireEvent.click(popOutButton("Pop out the console"));

    fireEvent.click(consoleButton(container) as HTMLElement);

    expect(open).toHaveBeenCalledTimes(2);
    expect(open.mock.calls[1]).toEqual([
      "/en/gato-devtools",
      "gato-devtools",
      FEATURES,
    ]);
    expect(win.focus).toHaveBeenCalledTimes(1);
    expect(region()).toBeNull();
    expect(
      (consoleButton(container) as HTMLElement).getAttribute("data-popped-out"),
    ).toBe("true");
  });

  it("returns to the docked console once the pop-out window is closed", () => {
    const win = popup();
    stubOpen(win);
    const { container } = mount();
    openByClick(container);
    fireEvent.click(popOutButton("Pop out the console"));

    win.closed = true;
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    const button = consoleButton(container) as HTMLElement;
    expect(button.getAttribute("data-popped-out")).not.toBe("true");
    expect(button.getAttribute("title")).toBe("Open GatoJS dev console");
    fireEvent.click(button);
    expect(region()).not.toBeNull();
  });

  it("a plain button has no popped-out marker", () => {
    stubOpen(popup());
    const { container } = mount();

    expect(
      (consoleButton(container) as HTMLElement).getAttribute("data-popped-out"),
    ).not.toBe("true");
  });

  it("keeps the popped-out marker while the pop-out window stays open", () => {
    stubOpen(popup());
    const { container } = mount();
    openByClick(container);
    fireEvent.click(popOutButton("Pop out the console"));

    act(() => {
      vi.advanceTimersByTime(9000);
    });

    expect(
      (consoleButton(container) as HTMLElement).getAttribute("data-popped-out"),
    ).toBe("true");
  });

  it("stops polling once the pop-out window is closed", () => {
    const win = popup();
    stubOpen(win);
    const { container } = mount();
    openByClick(container);
    fireEvent.click(popOutButton("Pop out the console"));
    const clearInterval = vi.spyOn(globalThis, "clearInterval");

    win.closed = true;
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(clearInterval).toHaveBeenCalled();
    clearInterval.mockRestore();
  });

  it("stops polling when the console unmounts while popped out", () => {
    stubOpen(popup());
    const { container, unmount } = mount();
    openByClick(container);
    fireEvent.click(popOutButton("Pop out the console"));
    const clearInterval = vi.spyOn(globalThis, "clearInterval");

    unmount();

    expect(clearInterval).toHaveBeenCalled();
    clearInterval.mockRestore();
  });

  it("does not focus anything when re-opening is blocked", () => {
    const win = popup();
    const open = vi.fn().mockReturnValueOnce(win).mockReturnValue(null);
    vi.stubGlobal("open", open);
    const { container } = mount();
    openByClick(container);
    fireEvent.click(popOutButton("Pop out the console"));

    expect(() =>
      fireEvent.click(consoleButton(container) as HTMLElement),
    ).not.toThrow();

    expect(open).toHaveBeenCalledTimes(2);
    expect(win.focus).not.toHaveBeenCalled();
    expect(region()).toBeNull();
  });

  it("does not throw or poll while no pop-out window exists", () => {
    stubOpen(popup());
    mount();

    expect(() => {
      act(() => {
        vi.advanceTimersByTime(9000);
      });
    }).not.toThrow();
  });

  it("drops the blocked message once a later pop-out succeeds and the console is docked again", () => {
    const win = popup();
    const open = vi.fn().mockReturnValueOnce(null).mockReturnValue(win);
    vi.stubGlobal("open", open);
    const { container } = mount();
    openByClick(container);
    fireEvent.click(popOutButton("Pop out the console"));
    expect(screen.getByText("Pop-up blocked")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));
    openByClick(container);
    fireEvent.click(popOutButton("Pop out the console"));

    win.closed = true;
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    openByClick(container);

    expect(region()).not.toBeNull();
    expect(screen.queryByText("Pop-up blocked")).toBeNull();
  });

  it("stores the panel as closed and keeps the other settings when popping out", () => {
    seedSettings({ open: true, activeTab: "logs", thisPageOnly: true });
    stubOpen(popup());
    render(<DevConsole targetEnv="local" locale="en" />);

    fireEvent.click(popOutButton("Pop out the console"));

    expect(storedSettings()).toMatchObject({
      open: false,
      activeTab: "logs",
      thisPageOnly: true,
    });
  });
});
