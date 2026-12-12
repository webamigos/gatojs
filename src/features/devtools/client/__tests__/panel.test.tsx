import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { DevConsole } from "../dev-console";
import { messagesForLocale } from "../messages";
import { EmptyTab } from "../tabs/empty-tab";
import {
  installConsoleEnvironment,
  region,
  releaseCapture,
  seedSettings,
  setCapture,
} from "./console-test-kit";

vi.mock("@/devtools.generated", () => ({ moduleDevtoolsTabs: [] }));

installConsoleEnvironment();

const mountOpen = (locale = "en", settings: Record<string, unknown> = {}) => {
  seedSettings({ open: true, height: 300, ...settings });
  return render(<DevConsole targetEnv="local" locale={locale} />);
};

describe("panel resizing", () => {
  it("grows by 24 px on ArrowUp and reports it", () => {
    mountOpen();
    const handle = screen.getByRole("separator");

    const notPrevented = fireEvent.keyDown(handle, { key: "ArrowUp" });

    expect(notPrevented).toBe(false);
    expect(region()?.style.height).toBe("324px");
    expect(handle.getAttribute("aria-valuenow")).toBe("324");
  });

  it("shrinks by 24 px on ArrowDown", () => {
    mountOpen();
    const handle = screen.getByRole("separator");

    const notPrevented = fireEvent.keyDown(handle, { key: "ArrowDown" });

    expect(notPrevented).toBe(false);
    expect(region()?.style.height).toBe("276px");
  });

  it("stays at 120 px on ArrowDown at the minimum", () => {
    mountOpen("en", { height: 120 });

    fireEvent.keyDown(screen.getByRole("separator"), { key: "ArrowDown" });

    expect(region()?.style.height).toBe("120px");
  });

  it("ignores other keys on the handle", () => {
    mountOpen();

    const notPrevented = fireEvent.keyDown(screen.getByRole("separator"), {
      key: "a",
    });

    expect(notPrevented).toBe(true);
    expect(region()?.style.height).toBe("300px");
  });

  it("describes the handle range", () => {
    mountOpen();
    const handle = screen.getByRole("separator");

    expect(handle.getAttribute("aria-orientation")).toBe("horizontal");
    expect(handle.getAttribute("aria-valuemin")).toBe("120");
    expect(handle.getAttribute("aria-valuemax")).toBe("810");
    expect(handle.getAttribute("aria-valuenow")).toBe("300");
    expect(handle.getAttribute("tabindex")).toBe("0");
  });

  it("follows the pointer while dragging", () => {
    mountOpen();
    const handle = screen.getByRole("separator");

    fireEvent.pointerDown(handle, { clientY: 600, pointerId: 3 });
    fireEvent.pointerMove(handle, { clientY: 488, pointerId: 3 });

    expect(region()?.style.height).toBe("412px");
  });

  it("captures the pointer and releases it when the drag ends", () => {
    mountOpen();
    const handle = screen.getByRole("separator");

    fireEvent.pointerDown(handle, { clientY: 600, pointerId: 3 });
    expect(setCapture).toHaveBeenCalledWith(3);
    fireEvent.pointerUp(handle, { clientY: 600, pointerId: 3 });
    expect(releaseCapture).toHaveBeenCalledWith(3);

    fireEvent.pointerMove(handle, { clientY: 200, pointerId: 3 });
    expect(region()?.style.height).toBe("300px");
  });

  it("releases the pointer when the drag is cancelled", () => {
    mountOpen();
    const handle = screen.getByRole("separator");

    fireEvent.pointerDown(handle, { clientY: 600, pointerId: 3 });
    fireEvent.pointerCancel(handle, { pointerId: 3 });

    expect(releaseCapture).toHaveBeenCalledWith(3);
  });

  it("ignores pointer moves when no drag started", () => {
    mountOpen();

    fireEvent.pointerMove(screen.getByRole("separator"), { clientY: 200 });

    expect(region()?.style.height).toBe("300px");
  });

  it("maximizes to 90% of the viewport", () => {
    mountOpen();

    fireEvent.click(
      screen.getByRole("button", { name: "Maximize the console" }),
    );

    expect(region()?.style.height).toBe("810px");
  });
});

describe("panel closing", () => {
  it("closes on Escape pressed on the resize handle", () => {
    mountOpen();

    fireEvent.keyDown(screen.getByRole("separator"), { key: "Escape" });

    expect(region()).toBeNull();
  });

  it("closes on Escape pressed in the settings shortcut field", () => {
    mountOpen("en", { activeTab: "settings" });

    fireEvent.keyDown(screen.getByLabelText("Keyboard shortcut"), {
      key: "Escape",
    });

    expect(region()).toBeNull();
  });

  it("keeps Escape from reaching the page", () => {
    const pageListener = vi.fn();
    document.addEventListener("keydown", pageListener);
    mountOpen();

    fireEvent.keyDown(screen.getByRole("separator"), { key: "Escape" });
    document.removeEventListener("keydown", pageListener);

    expect(pageListener).not.toHaveBeenCalled();
  });

  it("does not close on another key", () => {
    mountOpen();

    fireEvent.keyDown(screen.getByRole("separator"), { key: "Enter" });

    expect(region()).not.toBeNull();
  });

  it("closes with the close button", () => {
    mountOpen();

    fireEvent.click(screen.getByRole("button", { name: "Close the console" }));

    expect(region()).toBeNull();
  });
});

describe("panel accessible names", () => {
  it("are English on locale en", () => {
    mountOpen("en");

    expect(
      screen.getByRole("region", { name: "GatoJS dev console" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tablist", { name: "Dev console sections" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("separator", { name: "Resize the console" }),
    ).toBeInTheDocument();
    const close = screen.getByRole("button", { name: "Close the console" });
    expect(close.getAttribute("title")).toBe("Close the console");
    const maximize = screen.getByRole("button", {
      name: "Maximize the console",
    });
    expect(maximize.getAttribute("title")).toBe("Maximize the console");
  });

  it("are Polish on locale pl", () => {
    mountOpen("pl");

    expect(
      screen.getByRole("region", { name: "Konsola deweloperska GatoJS" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tablist", { name: "Sekcje konsoli deweloperskiej" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("separator", { name: "Zmień wysokość konsoli" }),
    ).toBeInTheDocument();
    const close = screen.getByRole("button", { name: "Zamknij konsolę" });
    expect(close.getAttribute("title")).toBe("Zamknij konsolę");
    const maximize = screen.getByRole("button", {
      name: "Maksymalizuj konsolę",
    });
    expect(maximize.getAttribute("title")).toBe("Maksymalizuj konsolę");
  });

  it("names the restore button after maximizing", () => {
    mountOpen("pl");

    fireEvent.click(
      screen.getByRole("button", { name: "Maksymalizuj konsolę" }),
    );

    const restore = screen.getByRole("button", {
      name: "Przywróć rozmiar konsoli",
    });
    expect(restore.getAttribute("title")).toBe("Przywróć rozmiar konsoli");
  });
});

describe("tabs", () => {
  it("lists the nine core tabs and settings in English", () => {
    mountOpen("en");

    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Commands",
      "Events",
      "Context",
      "Permissions",
      "Database",
      "Requests",
      "Logs",
      "Modules",
      "Slots",
      "Settings",
    ]);
  });

  it("lists the nine core tabs and settings in Polish", () => {
    mountOpen("pl");

    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Komendy",
      "Zdarzenia",
      "Kontekst",
      "Uprawnienia",
      "Baza danych",
      "Żądania",
      "Logi",
      "Moduły",
      "Sloty",
      "Ustawienia",
    ]);
  });

  it("marks only the active tab as selected and focusable", () => {
    mountOpen("en", { activeTab: "logs" });

    const tabs = screen.getAllByRole("tab");
    const selected = tabs.filter(
      (tab) => tab.getAttribute("aria-selected") === "true",
    );
    expect(selected.map((tab) => tab.textContent)).toEqual(["Logs"]);
    expect(
      tabs.map((tab) => [tab.textContent, tab.getAttribute("tabindex")]),
    ).toEqual([
      ["Commands", "-1"],
      ["Events", "-1"],
      ["Context", "-1"],
      ["Permissions", "-1"],
      ["Database", "-1"],
      ["Requests", "-1"],
      ["Logs", "0"],
      ["Modules", "-1"],
      ["Slots", "-1"],
      ["Settings", "-1"],
    ]);
    expect(tabs[0]?.getAttribute("aria-controls")).toBe(
      "gato-devtools-tabpanel",
    );
  });

  it("labels the tabpanel with the selected tab", () => {
    mountOpen("en", { activeTab: "logs" });

    const labelledBy = screen
      .getByRole("tabpanel")
      .getAttribute("aria-labelledby");
    expect(labelledBy).toBe("gato-devtools-tab-logs");
    expect(screen.getByRole("tab", { name: "Logs" }).getAttribute("id")).toBe(
      labelledBy,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Events" }));

    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(
      screen.getByRole("tab", { name: "Events" }).getAttribute("id"),
    );
  });

  it("selects the clicked tab", () => {
    mountOpen("en");

    fireEvent.click(screen.getByRole("tab", { name: "Events" }));

    expect(
      screen.getByRole("tab", { name: "Events" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      screen
        .getByRole("tab", { name: "Commands" })
        .getAttribute("aria-selected"),
    ).toBe("false");
  });

  it("falls back to the first tab for an unknown stored tab", () => {
    mountOpen("en", { activeTab: "bogus" });

    expect(
      screen
        .getByRole("tab", { name: "Commands" })
        .getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("shows the tab panel in a core tab and the settings in the settings tab", () => {
    mountOpen("en");
    const panel = screen.getByRole("tabpanel");
    expect(panel.getAttribute("id")).toBe("gato-devtools-tabpanel");

    fireEvent.click(screen.getByRole("tab", { name: "Settings" }));

    expect(screen.getByRole("tabpanel").textContent).not.toContain(
      "Nothing to show here yet",
    );
    expect(screen.getByLabelText("Keyboard shortcut")).toBeInTheDocument();
  });

  it("renders the empty tab placeholder in English", () => {
    render(
      <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
        <EmptyTab />
      </TestIntlProvider>,
    );

    expect(screen.getByText("Nothing to show here yet")).toBeInTheDocument();
    expect(
      screen.getByText("This section fills in as the console gains features."),
    ).toBeInTheDocument();
  });

  it("renders the empty tab placeholder in Polish", () => {
    render(
      <TestIntlProvider locale="pl" messages={messagesForLocale("pl")}>
        <EmptyTab />
      </TestIntlProvider>,
    );

    expect(
      screen.getByText("Nie ma tu jeszcze nic do pokazania"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Ta sekcja wypełni się, gdy konsola dostanie kolejne funkcje.",
      ),
    ).toBeInTheDocument();
  });
});
