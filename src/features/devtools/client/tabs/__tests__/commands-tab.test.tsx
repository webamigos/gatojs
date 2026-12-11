import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  commandData,
  entry,
  installTabEnvironment,
  mountTab,
} from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

installTabEnvironment();

const row = (name: RegExp) => screen.getByRole("button", { name });
const details = () => screen.getByLabelText("Details");

const failedLastAdmin = () =>
  entry(
    "command",
    commandData({
      key: "users.remove",
      success: false,
      code: "users.last-admin",
      error: "Cannot remove the last active administrator",
      failedAt: "run",
    }),
  );

describe("commands tab list", () => {
  it("shows the empty state pointing manual-pattern commands to Requests", () => {
    mountTab("commands", []);

    expect(screen.getByText("No commands recorded")).toBeTruthy();
    expect(
      screen.getByText(
        "Commands written in the manual pattern (getOrgContext() + assertServiceModeConfirmed) appear in Requests, not here.",
      ),
    ).toBeTruthy();
  });

  it("shows the empty state in Polish", () => {
    mountTab("commands", [], { locale: "pl" });

    expect(screen.getByText("Brak zarejestrowanych komend")).toBeTruthy();
    expect(
      screen.getByText(
        "Komendy napisane we wzorcu ręcznym (getOrgContext() + assertServiceModeConfirmed) pojawiają się w Requests, nie tutaj.",
      ),
    ).toBeTruthy();
  });

  it("lists a row per command with title, badge, subtitle and duration", () => {
    mountTab("commands", [entry("command", commandData()), failedLastAdmin()]);

    const ok = row(/users\.invite/);
    expect(within(ok).getByText("ok")).toBeTruthy();
    expect(within(ok).getByText("3 steps")).toBeTruthy();
    expect(within(ok).getByText("12 ms")).toBeTruthy();
    const failed = row(/users\.remove/);
    expect(within(failed).getByText("failed")).toBeTruthy();
    expect(within(failed).getByText("failed at run")).toBeTruthy();
  });

  it.each([
    ["en", 1, "1 step"],
    ["en", 3, "3 steps"],
    ["pl", 1, "1 krok"],
    ["pl", 2, "2 kroki"],
    ["pl", 4, "4 kroki"],
    ["pl", 5, "5 kroków"],
    ["pl", 12, "12 kroków"],
    ["pl", 22, "22 kroki"],
  ])("formats the step count in %s for %i steps", (locale, count, expected) => {
    const steps = Array.from({ length: count }, (_, index) => ({
      name: `step-${index}`,
      durationMs: 1,
    }));
    mountTab("commands", [entry("command", commandData({ steps }))], {
      locale,
    });

    expect(within(row(/users\.invite/)).getByText(expected)).toBeTruthy();
  });

  it("shows the failing step and the denial in Polish", () => {
    mountTab(
      "commands",
      [
        failedLastAdmin(),
        entry(
          "command",
          commandData({
            key: "users.ban",
            success: false,
            code: "users.not-allowed",
            error: "Not allowed",
            failedAt: "permission",
          }),
        ),
      ],
      { locale: "pl" },
    );

    expect(
      within(row(/users\.remove/)).getByText("błąd w kroku run"),
    ).toBeTruthy();
    expect(
      within(row(/users\.ban/)).getByText("odmowa: users.not-allowed"),
    ).toBeTruthy();
  });

  it("shows a denial subtitle only for the permission step", () => {
    mountTab("commands", [
      entry(
        "command",
        commandData({
          key: "users.ban",
          success: false,
          code: "users.not-allowed",
          error: "Not allowed",
          failedAt: "permission",
        }),
      ),
      failedLastAdmin(),
    ]);

    expect(
      within(row(/users\.ban/)).getByText("denied: users.not-allowed"),
    ).toBeTruthy();
    expect(screen.getAllByText(/denied/)).toHaveLength(1);
  });

  it("shows the details of a selected row and none before selecting", () => {
    mountTab("commands", [entry("command", commandData()), failedLastAdmin()]);
    expect(screen.queryByLabelText("Details")?.textContent ?? "").not.toContain(
      "hook:audit.after",
    );

    fireEvent.click(row(/users\.invite/));

    const text = details().textContent ?? "";
    expect(text).toContain("users.invite");
    expect(text.indexOf("run")).toBeLessThan(text.indexOf("hook:audit.after"));
    expect(text.indexOf("hook:audit.after")).toBeLessThan(
      text.indexOf("commit"),
    );
  });

  it("narrows the list by the filter text", () => {
    mountTab("commands", [entry("command", commandData()), failedLastAdmin()]);

    fireEvent.change(screen.getByLabelText("Filter entries"), {
      target: { value: "remove" },
    });

    expect(screen.queryByRole("button", { name: /users\.invite/ })).toBeNull();
    expect(row(/users\.remove/)).toBeTruthy();
  });

  it("hides entries of other pages when this page only is on", () => {
    mountTab(
      "commands",
      [
        entry("command", commandData(), { page: "/dashboard" }),
        entry("command", commandData({ key: "files.delete" }), {
          page: "/files",
        }),
      ],
      { settings: { thisPageOnly: true } },
    );

    expect(row(/users\.invite/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /files\.delete/ })).toBeNull();
  });

  it("shows other pages when this page only is off", () => {
    mountTab("commands", [
      entry("command", commandData(), { page: "/dashboard" }),
      entry("command", commandData({ key: "files.delete" }), {
        page: "/files",
      }),
    ]);

    expect(row(/files\.delete/)).toBeTruthy();
  });
});

describe("commands tab error badge", () => {
  it("counts failed commands only", () => {
    mountTab("commands", [
      entry("command", commandData()),
      entry("command", commandData({ key: "a.one" })),
      failedLastAdmin(),
      entry(
        "command",
        commandData({
          key: "users.ban",
          success: false,
          code: "users.not-allowed",
          error: "Not allowed",
          failedAt: "permission",
        }),
      ),
    ]);

    expect(screen.getByRole("tab", { name: /Commands/ }).textContent).toBe(
      "Commands2",
    );
  });

  it("shows no count when no command failed", () => {
    mountTab("commands", [entry("command", commandData())]);

    expect(screen.getByRole("tab", { name: /Commands/ }).textContent).toBe(
      "Commands",
    );
  });
});

describe("commands tab error details", () => {
  it("shows the code line above the error text of a coded failure", () => {
    mountTab("commands", [failedLastAdmin()]);

    fireEvent.click(row(/users\.remove/));

    const codeLine = within(details()).getByText("code: users.last-admin");
    const message = within(details()).getByText(
      "Cannot remove the last active administrator",
    );
    expect(
      codeLine.compareDocumentPosition(message) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(details()).queryByText("legacy error (no code)")).toBeNull();
  });

  it("shows no code line for a success", () => {
    mountTab("commands", [entry("command", commandData())]);

    fireEvent.click(row(/users\.invite/));

    expect(within(details()).queryByText(/^code:/)).toBeNull();
    expect(within(details()).queryByText("legacy error (no code)")).toBeNull();
  });

  it("shows the text and a legacy hint for a failure without a code", () => {
    mountTab("commands", [
      entry(
        "command",
        commandData({
          key: "old.command",
          success: false,
          code: null,
          error: "Something broke",
          failedAt: "run",
        }),
      ),
    ]);

    fireEvent.click(row(/old\.command/));

    expect(within(details()).getByText("Something broke")).toBeTruthy();
    expect(within(details()).getByText("legacy error (no code)")).toBeTruthy();
    expect(within(details()).queryByText(/^code:/)).toBeNull();
  });

  it("shows the code in Polish chrome next to the untranslated error text", () => {
    mountTab("commands", [failedLastAdmin()], { locale: "pl" });

    fireEvent.click(row(/users\.remove/));

    const panel = screen.getByLabelText("Szczegóły");
    expect(within(panel).getByText("kod: users.last-admin")).toBeTruthy();
    expect(
      within(panel).getByText("Cannot remove the last active administrator"),
    ).toBeTruthy();
    expect(within(row(/users\.remove/)).getByText("błąd")).toBeTruthy();
  });

  it("shows the Polish legacy hint", () => {
    mountTab(
      "commands",
      [
        entry(
          "command",
          commandData({
            key: "old.command",
            success: false,
            code: null,
            error: "Something broke",
            failedAt: "run",
          }),
        ),
      ],
      { locale: "pl" },
    );

    fireEvent.click(row(/old\.command/));

    expect(
      within(screen.getByLabelText("Szczegóły")).getByText(
        "stary błąd (bez kodu)",
      ),
    ).toBeTruthy();
  });
});

describe("commands tab data rendering", () => {
  it("displays redacted values as recorded", () => {
    mountTab("commands", [
      entry(
        "command",
        commandData({
          input: { email: "a@example.com", password: "[REDACTED]" },
        }),
      ),
    ]);

    fireEvent.click(row(/users\.invite/));

    const text = details().textContent ?? "";
    expect(text).toContain("[REDACTED]");
    expect(text.toLowerCase()).not.toContain("unredacted");
  });

  it("renders markup in recorded data as text", () => {
    mountTab("commands", [
      entry(
        "command",
        commandData({
          key: "x.<img src=x onerror=alert(1)>",
          input: { note: "<script>alert(2)</script>" },
        }),
      ),
    ]);

    fireEvent.click(row(/x\./));

    expect(document.querySelector("img[src='x']")).toBeNull();
    expect(document.querySelector("script")).toBeNull();
    expect(details().textContent).toContain("<script>alert(2)</script>");
  });

  it("copies exactly the shown data as JSON", async () => {
    const copied: string[] = [];
    const writeText = vi.fn(async (text: string) => {
      copied.push(text);
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const data = commandData({ input: { password: "[REDACTED]" } });
    mountTab("commands", [entry("command", data)]);
    fireEvent.click(row(/users\.invite/));

    fireEvent.click(
      within(details()).getByRole("button", { name: "Copy as JSON" }),
    );

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(JSON.parse(copied[0])).toEqual(data);
  });

  it("labels the copy button in Polish", () => {
    mountTab("commands", [entry("command", commandData())], { locale: "pl" });

    fireEvent.click(row(/users\.invite/));

    expect(
      within(screen.getByLabelText("Szczegóły")).getByRole("button", {
        name: "Kopiuj jako JSON",
      }),
    ).toBeTruthy();
  });
});
