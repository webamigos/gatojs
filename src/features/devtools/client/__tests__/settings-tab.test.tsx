import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DevConsole } from "../dev-console";
import {
  consoleButton,
  installConsoleEnvironment,
  pressShortcut,
  region,
  seedSettings,
  storedSettings,
} from "./console-test-kit";

installConsoleEnvironment();

const mountSettings = (locale = "en", extra: Record<string, unknown> = {}) => {
  seedSettings({ open: true, height: 300, activeTab: "settings", ...extra });
  return render(<DevConsole targetEnv="local" locale={locale} />);
};

const shortcutField = () =>
  screen.getByLabelText("Keyboard shortcut") as HTMLInputElement;

describe("settings tab shortcut", () => {
  it("shows the current shortcut", () => {
    mountSettings();

    expect(shortcutField().value).toBe("Alt+Shift+G");
    expect(shortcutField().placeholder).toBe("Press a key combination");
    expect(shortcutField().readOnly).toBe(true);
  });

  it("records a pressed combination and swallows the key", () => {
    mountSettings();

    const notPrevented = fireEvent.keyDown(shortcutField(), {
      ctrlKey: true,
      altKey: true,
      code: "KeyK",
      key: "k",
    });

    expect(notPrevented).toBe(false);
    expect(shortcutField().value).toBe("Ctrl+Alt+K");
    expect(storedSettings()).toMatchObject({ shortcut: "Ctrl+Alt+K" });
  });

  it("does not record a modifier pressed alone but still swallows it", () => {
    mountSettings();

    const notPrevented = fireEvent.keyDown(shortcutField(), {
      altKey: true,
      code: "AltLeft",
      key: "Alt",
    });

    expect(notPrevented).toBe(false);
    expect(shortcutField().value).toBe("Alt+Shift+G");
    expect(storedSettings()).toMatchObject({ shortcut: "Alt+Shift+G" });
  });

  it("does not record Tab and lets focus move on", () => {
    mountSettings();

    const notPrevented = fireEvent.keyDown(shortcutField(), {
      altKey: true,
      code: "Tab",
      key: "Tab",
    });

    expect(notPrevented).toBe(true);
    expect(shortcutField().value).toBe("Alt+Shift+G");
  });

  it("does not record Escape", () => {
    mountSettings();
    const field = shortcutField();

    fireEvent.keyDown(field, {
      altKey: true,
      code: "Escape",
      key: "Escape",
    });

    expect(field.value).toBe("Alt+Shift+G");
    expect(storedSettings()).toMatchObject({ shortcut: "Alt+Shift+G" });
  });

  it("binds the new shortcut and unbinds the old one", () => {
    mountSettings();
    fireEvent.keyDown(shortcutField(), {
      ctrlKey: true,
      altKey: true,
      code: "KeyK",
      key: "k",
    });
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));
    expect(region()).toBeNull();

    pressShortcut();
    expect(region()).toBeNull();

    pressShortcut(document.body, { ctrlKey: true, altKey: true, code: "KeyK" });
    expect(region()).not.toBeNull();
  });

  it("resets to the default shortcut", () => {
    mountSettings("en", { shortcut: "Ctrl+Alt+K" });
    const reset = screen.getByRole("button", { name: "Reset" });
    expect(reset).toBeEnabled();

    fireEvent.click(reset);

    expect(shortcutField().value).toBe("Alt+Shift+G");
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
    expect(storedSettings()).toMatchObject({ shortcut: "Alt+Shift+G" });
  });

  it("has the reset button disabled on the default shortcut", () => {
    mountSettings();

    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
  });
});

describe("settings tab hide button", () => {
  it("hides the floating button until reload while the shortcut still works", () => {
    const { container } = mountSettings();
    const hide = screen.getByRole("switch", {
      name: "Hide the floating button",
    });
    expect(hide.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(hide);
    expect(hide.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    expect(consoleButton(container)).toBeNull();
    pressShortcut();
    expect(region()).not.toBeNull();
    expect(storedSettings()).toMatchObject({ hideButton: false });
  });

  it("brings the button back after a remount", () => {
    const first = mountSettings();
    fireEvent.click(
      screen.getByRole("switch", { name: "Hide the floating button" }),
    );
    first.unmount();
    seedSettings({ open: false });

    const second = render(<DevConsole targetEnv="local" locale="en" />);

    expect(consoleButton(second.container)).not.toBeNull();
  });
});

describe("settings tab this page only", () => {
  it("toggles and persists the filter", () => {
    const first = mountSettings();
    const toggle = screen.getByRole("switch", { name: "This page only" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(storedSettings()).toMatchObject({ thisPageOnly: true });
    first.unmount();

    render(<DevConsole targetEnv="local" locale="en" />);
    expect(
      screen
        .getByRole("switch", { name: "This page only" })
        .getAttribute("aria-checked"),
    ).toBe("true");

    fireEvent.click(screen.getByRole("switch", { name: "This page only" }));
    expect(storedSettings()).toMatchObject({ thisPageOnly: false });
  });
});

describe("settings tab texts", () => {
  it("are literal English", () => {
    mountSettings("en");
    const text = screen.getByRole("tabpanel").textContent;

    expect(text).toContain("Keyboard shortcut");
    expect(text).toContain(
      "Press a new key combination to change it. It works anywhere except inside form fields.",
    );
    expect(text).toContain("Hide the floating button");
    expect(text).toContain(
      "Lasts until the page is reloaded. The shortcut still opens the console.",
    );
    expect(text).toContain("This page only");
    expect(text).toContain(
      "Show only the entries recorded on the page you are looking at.",
    );
  });

  it("are literal Polish", () => {
    mountSettings("pl");
    const text = screen.getByRole("tabpanel").textContent;

    expect(text).toContain("Skrót klawiszowy");
    expect(text).toContain(
      "Naciśnij nową kombinację klawiszy, aby ją zmienić. Działa wszędzie poza polami formularzy.",
    );
    expect(text).toContain("Ukryj pływający przycisk");
    expect(text).toContain(
      "Do przeładowania strony. Skrót nadal otwiera konsolę.",
    );
    expect(text).toContain("Tylko ta strona");
    expect(text).toContain(
      "Pokazuj tylko wpisy zarejestrowane na oglądanej stronie.",
    );
    expect(
      screen.getByLabelText("Skrót klawiszowy").getAttribute("placeholder"),
    ).toBe("Naciśnij kombinację klawiszy");
    expect(screen.getByRole("button", { name: "Przywróć" })).toBeDisabled();
  });
});
