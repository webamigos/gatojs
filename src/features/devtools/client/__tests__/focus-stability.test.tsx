import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DevConsole } from "../dev-console";
import {
  consoleButton,
  installConsoleEnvironment,
  region,
  seedSettings,
} from "./console-test-kit";

installConsoleEnvironment();

const tree = (locale: string) => (
  <>
    <button type="button">outside action</button>
    <DevConsole targetEnv="local" locale={locale} />
  </>
);

const outside = () => screen.getByRole("button", { name: "outside action" });

const mountWithFocusedOutside = (locale = "en") => {
  const view = render(<button type="button">outside action</button>);
  outside().focus();
  view.rerender(tree(locale));
  return view;
};

describe("a closed console", () => {
  it("does not take focus on mount", () => {
    const { container } = mountWithFocusedOutside();

    expect(consoleButton(container)).not.toBeNull();
    expect(document.activeElement).toBe(outside());
  });

  it("keeps focus where it is across re-renders while closed", () => {
    const { rerender } = mountWithFocusedOutside();

    rerender(tree("en"));
    expect(document.activeElement).toBe(outside());

    rerender(tree("pl"));
    expect(document.activeElement).toBe(outside());
  });

  it("keeps focus on the page when its own settings change while closed", () => {
    const { container } = mountWithFocusedOutside();
    const button = consoleButton(container) as HTMLElement;

    fireEvent.pointerDown(button, { clientY: 800, pointerId: 1 });
    fireEvent.pointerMove(button, { clientY: 700, pointerId: 1 });
    fireEvent.pointerUp(button, { clientY: 700, pointerId: 1 });

    expect(button.style.bottom).toBe("116px");
    expect(document.activeElement).toBe(outside());
  });
});

describe("a console mounted open", () => {
  it("leaves focus on the page element after mount", () => {
    seedSettings({ open: true, height: 300, activeTab: "logs" });

    mountWithFocusedOutside();

    expect(region()).not.toBeNull();
    expect(document.activeElement).toBe(outside());
  });

  it("leaves focus on the page element after a re-render", () => {
    seedSettings({ open: true, height: 300, activeTab: "logs" });
    const { rerender } = mountWithFocusedOutside();

    rerender(tree("en"));
    rerender(tree("pl"));

    expect(document.activeElement).toBe(outside());
  });

  it("still selects the stored tab without focusing it", () => {
    seedSettings({ open: true, height: 300, activeTab: "logs" });

    mountWithFocusedOutside();

    const logs = screen.getByRole("tab", { name: "Logs" });
    expect(logs.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).not.toBe(logs);
  });
});
