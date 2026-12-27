import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DevConsole } from "../dev-console";
import {
  installConsoleEnvironment,
  pressShortcut,
  region,
  seedSettings,
} from "./console-test-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

installConsoleEnvironment();

afterEach(cleanup);

const fromOtherTab = (settings: Record<string, unknown>) =>
  act(() => {
    seedSettings(settings);
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "gato.devtools.v1",
        newValue: JSON.stringify(settings),
      }),
    );
  });

const mount = () => render(<DevConsole targetEnv="local" locale="en" />);

describe("the console when another tab changes the settings", () => {
  it("stays closed when the other one opens, and takes its new shortcut", () => {
    mount();

    fromOtherTab({ open: true, height: 700, shortcut: "Ctrl+Shift+K" });

    expect(region()).toBeNull();
    pressShortcut();
    expect(region()).toBeNull();
    pressShortcut(document.body, {
      ctrlKey: true,
      shiftKey: true,
      code: "KeyK",
    });
    expect(region()).not.toBeNull();
  });

  it("stays open with its height when the other one closes, and takes its page filter", () => {
    seedSettings({ open: true, height: 412 });
    mount();

    fromOtherTab({ open: false, height: 200, thisPageOnly: true });

    expect(region()?.style.height).toBe("412px");
    expect(
      screen
        .getByRole("button", { name: "This page only" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
});
