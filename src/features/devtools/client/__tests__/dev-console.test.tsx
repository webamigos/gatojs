import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { DevConsole } from "../dev-console";

const EN_LABEL = "Open GatoJS dev console";
const PL_LABEL = "Otwórz konsolę deweloperską GatoJS";
const STORAGE_KEY = "gato.devtools.v1";

const findButton = (container: HTMLElement) =>
  container.querySelector<HTMLElement>("button[data-gato-devtools-button]");

const openByClick = (container: HTMLElement) => {
  const button = findButton(container);
  if (button === null) {
    throw new Error("button missing");
  }
  fireEvent.click(button);
};

const region = () => screen.queryByRole("region");

const pressShortcut = (target: Element = document.body) =>
  fireEvent.keyDown(target, {
    altKey: true,
    shiftKey: true,
    code: "KeyG",
    key: "G",
  });

beforeAll(() => {
  if (typeof window.PointerEvent === "undefined") {
    class PointerEventPolyfill extends MouseEvent {}
    Object.defineProperty(window, "PointerEvent", {
      value: PointerEventPolyfill,
      configurable: true,
    });
  }
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.hasPointerCapture = () => true;
});

beforeEach(() => {
  Object.defineProperty(window, "innerHeight", {
    value: 900,
    configurable: true,
    writable: true,
  });
  window.localStorage.clear();
  document.body.removeAttribute("style");
  document.documentElement.removeAttribute("style");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("dev console button", () => {
  it("renders the English label on locale en", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    const button = findButton(container);
    expect(button).not.toBeNull();
    expect(button?.getAttribute("aria-label")).toBe(EN_LABEL);
    expect(screen.getByRole("button", { name: EN_LABEL })).toBe(button);
  });

  it("renders the Polish label on locale pl", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="pl" />);

    const button = findButton(container);
    expect(button?.getAttribute("aria-label")).toBe(PL_LABEL);
    expect(screen.getByRole("button", { name: PL_LABEL })).toBe(button);
  });

  it("is 36 px, pinned to the right edge and uses the brand eye", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    const button = findButton(container);
    expect(button?.style.right).toBe("16px");
    expect(button?.style.bottom).toBe("16px");
    expect(button?.style.width).toBe("36px");
    expect(button?.style.height).toBe("36px");
    expect(button?.querySelector('circle[fill="#F4B740"]')).not.toBeNull();
    expect(button?.querySelector('path[fill="#13111C"]')).not.toBeNull();
  });

  it("sits below the toast container in the stacking order", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    const zIndex = Number(findButton(container)?.style.zIndex);
    expect(zIndex).toBeGreaterThan(0);
    expect(zIndex).toBeLessThan(999999999);
  });

  it("reads the stored button offset", () => {
    window.localStorage.setItem(STORAGE_KEY, '{"buttonOffset":120}');
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    expect(findButton(container)?.style.bottom).toBe("120px");
  });

  it("clamps a stored button offset that is outside the viewport", () => {
    window.localStorage.setItem(STORAGE_KEY, '{"buttonOffset":5000}');
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    expect(findButton(container)?.style.bottom).toBe("848px");
  });
});

describe("dev console panel", () => {
  it("is closed until the button is clicked", () => {
    render(<DevConsole targetEnv="local" locale="en" />);

    expect(region()).toBeNull();
  });

  it("opens a region of half the viewport on click", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    expect(region()?.style.height).toBe("450px");
  });

  it("renders a tablist with the nine core tabs", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    expect(screen.getByRole("tablist")).toBeInTheDocument();
    expect(screen.getAllByRole("tab").length).toBeGreaterThanOrEqual(9);
  });

  it("gives the region an accessible name", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    expect(region()?.getAttribute("aria-label")).toBeTruthy();
  });

  it("toggles with the shortcut", () => {
    render(<DevConsole targetEnv="local" locale="en" />);

    pressShortcut();
    expect(region()).not.toBeNull();

    pressShortcut();
    expect(region()).toBeNull();
  });

  it("ignores the shortcut while an input has focus", () => {
    render(
      <>
        <input aria-label="outside field" />
        <DevConsole targetEnv="local" locale="en" />
      </>,
    );
    const input = screen.getByLabelText("outside field");
    input.focus();

    pressShortcut(input);

    expect(region()).toBeNull();
  });

  it("ignores a shortcut with ctrl held", () => {
    render(<DevConsole targetEnv="local" locale="en" />);

    fireEvent.keyDown(document.body, {
      altKey: true,
      shiftKey: true,
      ctrlKey: true,
      code: "KeyG",
    });

    expect(region()).toBeNull();
  });

  it("closes on Escape when focus is inside the panel", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    openByClick(container);
    const tab = screen.getAllByRole("tab")[0];
    tab?.focus();

    fireEvent.keyDown(tab as Element, { key: "Escape", code: "Escape" });

    expect(region()).toBeNull();
  });

  it("does not close on Escape when focus is outside the panel", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    openByClick(container);

    fireEvent.keyDown(document.body, { key: "Escape", code: "Escape" });

    expect(region()).not.toBeNull();
  });

  it("clamps a drag of the handle to the minimum height", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    openByClick(container);
    const handle = screen.getByRole("separator");

    fireEvent.pointerDown(handle, { clientY: 603, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 850, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientY: 850, pointerId: 1 });

    expect(region()?.style.height).toBe("120px");
  });

  it("opens at half of an 800 px viewport", () => {
    window.innerHeight = 800;
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    expect(region()?.style.height).toBe("400px");
  });

  it("keeps a stored height of 300 px over the half-viewport default", () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ height: 300 }));
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    expect(region()?.style.height).toBe("300px");
  });

  it("opens at the 120 px minimum on a 200 px viewport", () => {
    window.innerHeight = 200;
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    expect(region()?.style.height).toBe("120px");
  });

  it("resizes with ArrowUp on the handle", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    openByClick(container);
    const handle = screen.getByRole("separator");

    fireEvent.keyDown(handle, { key: "ArrowUp" });

    expect(region()?.style.height).toBe("474px");
  });

  it("maximizes and restores to the earlier height", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);
    openByClick(container);

    fireEvent.click(screen.getByRole("button", { name: /maximi[sz]e/i }));
    expect(region()?.style.height).not.toBe("450px");

    fireEvent.click(screen.getByRole("button", { name: /restore/i }));
    expect(region()?.style.height).toBe("450px");
  });

  it("opens with defaults when reading storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    expect(region()?.style.height).toBe("450px");
  });

  it("opens with defaults when writing storage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    expect(region()?.style.height).toBe("450px");
  });

  it("reads a resized height back after a remount", () => {
    const first = render(<DevConsole targetEnv="local" locale="en" />);
    openByClick(first.container);
    const handle = screen.getByRole("separator");
    fireEvent.pointerDown(handle, { clientY: 603, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 488, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientY: 488, pointerId: 1 });
    expect(region()?.style.height).toBe("412px");
    first.unmount();

    const second = render(<DevConsole targetEnv="local" locale="en" />);
    if (region() === null) {
      openByClick(second.container);
    }

    expect(region()?.style.height).toBe("412px");
  });

  it("starts at the stored height", () => {
    window.localStorage.setItem(STORAGE_KEY, '{"height":412}');
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    if (region() === null) {
      openByClick(container);
    }

    expect(region()?.style.height).toBe("412px");
  });
});

describe("dev console page effects", () => {
  it("pads the body and publishes the height while open", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    expect(document.body.style.paddingBottom).toBe("450px");
    expect(
      document.documentElement.style.getPropertyValue("--gato-devtools-height"),
    ).toBe("450px");
  });

  it("restores the earlier inline padding and removes the variable on close", () => {
    document.body.style.paddingBottom = "8px";
    render(<DevConsole targetEnv="local" locale="en" />);

    pressShortcut();
    expect(document.body.style.paddingBottom).toBe("450px");

    pressShortcut();
    expect(document.body.style.paddingBottom).toBe("8px");
    expect(
      document.documentElement.style.getPropertyValue("--gato-devtools-height"),
    ).toBe("");
  });

  it("leaves no padding behind when there was none", () => {
    render(<DevConsole targetEnv="local" locale="en" />);

    pressShortcut();
    pressShortcut();

    expect(document.body.style.paddingBottom).toBe("");
  });

  it("cleans up on unmount while open", () => {
    document.body.style.paddingBottom = "8px";
    const { unmount } = render(<DevConsole targetEnv="local" locale="en" />);
    act(() => pressShortcut());

    unmount();

    expect(document.body.style.paddingBottom).toBe("8px");
    expect(
      document.documentElement.style.getPropertyValue("--gato-devtools-height"),
    ).toBe("");
  });
});

describe("dev console client marker", () => {
  it("carries the client marker as its display name", () => {
    expect(DevConsole.displayName).toBe("__GATO_DEVTOOLS_CLIENT__");
  });
});
