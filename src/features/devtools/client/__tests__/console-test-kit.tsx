import { fireEvent, screen } from "@testing-library/react";
import { beforeAll, beforeEach, vi } from "vitest";

export const STORAGE_KEY = "gato.devtools.v1";

export const setCapture = vi.fn();
export const releaseCapture = vi.fn();

export const installConsoleEnvironment = () => {
  beforeAll(() => {
    if (typeof window.PointerEvent === "undefined") {
      class PointerEventPolyfill extends MouseEvent {
        pointerId: number;
        constructor(type: string, init: PointerEventInit = {}) {
          super(type, init);
          this.pointerId = init.pointerId ?? 0;
        }
      }
      Object.defineProperty(window, "PointerEvent", {
        value: PointerEventPolyfill,
        configurable: true,
      });
    }
  });

  beforeEach(() => {
    Element.prototype.setPointerCapture = setCapture;
    Element.prototype.releasePointerCapture = releaseCapture;
    Object.defineProperty(window, "innerHeight", {
      value: 900,
      configurable: true,
      writable: true,
    });
    window.localStorage.clear();
    document.body.removeAttribute("style");
    document.documentElement.removeAttribute("style");
  });
};

export const consoleButton = (container: HTMLElement) =>
  container.querySelector<HTMLElement>("button[data-gato-devtools-button]");

export const openByClick = (container: HTMLElement) => {
  const button = consoleButton(container);
  if (button === null) {
    throw new Error("button missing");
  }
  fireEvent.click(button);
};

export const region = () => screen.queryByRole("region");

export const storedSettings = (): unknown =>
  JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");

export const pressShortcut = (
  target: Element = document.body,
  init: KeyboardEventInit = { altKey: true, shiftKey: true, code: "KeyG" },
) => fireEvent.keyDown(target, init);

export const seedSettings = (settings: Record<string, unknown>) =>
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
