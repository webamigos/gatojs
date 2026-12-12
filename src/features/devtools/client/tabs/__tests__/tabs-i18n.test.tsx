import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../__tests__/tab-test-kit";
import { LogsTab } from "../logs";
import { RequestsTab } from "../requests";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const request = (
  seq: number,
  overrides: Record<string, unknown> = {},
  requestId = `r${seq}`,
) =>
  entry(
    seq,
    "request",
    {
      method: "GET",
      path: `/pl/p${seq}`,
      route: null,
      status: 200,
      type: "other",
      actionId: null,
      ...overrides,
    },
    { requestId, durationMs: 1 },
  );

const log = (seq: number, level: string, message: string) =>
  entry(seq, "log", { level, message, attributes: {} });

describe("Requests tab translations", () => {
  beforeEach(resetStore);

  it("translates the server action detail", () => {
    seed(request(1, { method: "POST", type: "action", actionId: "4003abc" }));

    renderTab(<RequestsTab />);

    expect(screen.getByText("action 4003abc")).toBeTruthy();
  });

  it("translates the server action detail to Polish", () => {
    seed(request(1, { method: "POST", type: "action", actionId: "4003abc" }));

    renderTab(<RequestsTab />, { locale: "pl" });

    expect(screen.getByText("akcja 4003abc")).toBeTruthy();
    expect(screen.queryByText("action 4003abc")).toBeNull();
  });

  const children = [
    entry(2, "command", { key: "k.command" }, { requestId: "r1" }),
    entry(3, "event", { name: "e.event" }, { requestId: "r1" }),
    entry(4, "permission", { key: "k.permission" }, { requestId: "r1" }),
    entry(
      5,
      "query",
      { sql: "SELECT child", durationMs: 1, target: null },
      { requestId: "r1" },
    ),
    entry(
      6,
      "log",
      { level: "info", message: "child log", attributes: {} },
      { requestId: "r1" },
    ),
    entry(
      7,
      "tenant-scope",
      {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      },
      { requestId: "r1" },
    ),
  ];

  const kindLabels = {
    en: ["Command", "Event", "Permission", "Query", "Log", "Tenant scope"],
    pl: [
      "Komenda",
      "Zdarzenie",
      "Uprawnienie",
      "Zapytanie",
      "Log",
      "Zakres organizacji",
    ],
  } as const;

  it.each(["en", "pl"] as const)(
    "translates the kind badges of child entries in %s",
    (locale) => {
      seed(request(1), ...children);

      renderTab(<RequestsTab />, { locale });
      fireEvent.click(screen.getByRole("button", { name: /GET \/pl\/p1/ }));

      const button = screen.getByRole("button", { name: /GET \/pl\/p1/ });
      const details = document.getElementById(
        button.getAttribute("aria-controls") as string,
      ) as HTMLElement;
      const items = within(details).getAllByRole("listitem");
      const badges = items.map((item) => item.firstElementChild?.textContent);
      expect(badges).toEqual(kindLabels[locale]);
    },
  );

  it("shows an unknown child kind as it is", () => {
    seed(request(1), entry(2, "custom", { slot: "x" }, { requestId: "r1" }));

    renderTab(<RequestsTab />);
    fireEvent.click(screen.getByRole("button", { name: /GET \/pl\/p1/ }));

    expect(screen.getAllByText("custom").length).toBeGreaterThan(0);
  });
});

describe("Requests tab accessibility", () => {
  beforeEach(resetStore);

  it("keeps each request row a real list item of the requests list", () => {
    seed(request(1), request(2), request(3));

    renderTab(<RequestsTab />);

    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  });

  it("points aria-controls of the expand button at the details element", () => {
    seed(
      request(1),
      entry(2, "command", { key: "only.one" }, { requestId: "r1" }),
    );

    renderTab(<RequestsTab />);
    const button = screen.getByRole("button", { name: /GET \/pl\/p1/ });
    fireEvent.click(button);

    const controlled = button.getAttribute("aria-controls");
    expect(controlled).toBeTruthy();
    const details = document.getElementById(controlled as string);
    expect(details).not.toBeNull();
    expect(within(details as HTMLElement).getByText("only.one")).toBeTruthy();
  });

  it("gives each request its own controlled id", () => {
    seed(request(1), request(2));

    renderTab(<RequestsTab />);
    const ids = screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-controls"));

    expect(new Set(ids).size).toBe(2);
    expect(ids).not.toContain(null);
  });

  it("labels the status badge with its meaning", () => {
    seed(request(1, { status: 200 }));

    renderTab(<RequestsTab />);

    expect(screen.getByLabelText("Status 200")).toBeTruthy();
  });

  it("labels the status badge in Polish", () => {
    seed(request(1, { status: 404 }));

    renderTab(<RequestsTab />, { locale: "pl" });

    expect(screen.getByLabelText("Kod 404")).toBeTruthy();
  });
});

describe("Logs tab translations and thresholds", () => {
  beforeEach(resetStore);

  const everyLevel = () =>
    seed(
      log(1, "debug", "d line"),
      log(2, "info", "i line"),
      log(3, "warn", "w line"),
      log(4, "error", "e line"),
    );

  const badgeOf = (message: string) =>
    screen.getByText(message).previousElementSibling?.textContent;

  it("translates the level badges to English", () => {
    everyLevel();

    renderTab(<LogsTab />);

    expect(badgeOf("d line")).toBe("Debug");
    expect(badgeOf("i line")).toBe("Info");
    expect(badgeOf("w line")).toBe("Warn");
    expect(badgeOf("e line")).toBe("Error");
  });

  it("translates the level badges to Polish", () => {
    everyLevel();

    renderTab(<LogsTab />, { locale: "pl" });

    expect(badgeOf("d line")).toBe("Debug");
    expect(badgeOf("i line")).toBe("Info");
    expect(badgeOf("w line")).toBe("Ostrzeżenie");
    expect(badgeOf("e line")).toBe("Błąd");
  });

  const optionTexts = () =>
    Array.from(
      (screen.getByLabelText(/^(Level|Poziom)$/) as HTMLSelectElement).options,
    ).map((option) => option.textContent);

  it("words the level options as thresholds in English", () => {
    everyLevel();

    renderTab(<LogsTab />);

    expect(optionTexts()).toEqual([
      "All levels",
      "Info and above",
      "Warn and above",
      "Error only",
    ]);
  });

  it("words the level options as thresholds in Polish", () => {
    everyLevel();

    renderTab(<LogsTab />, { locale: "pl" });

    expect(optionTexts()).toEqual([
      "Wszystkie poziomy",
      "Info i wyżej",
      "Ostrzeżenia i wyżej",
      "Tylko błędy",
    ]);
  });

  it("does not crash on a log whose message is an object", () => {
    seed(
      entry(1, "log", { level: "info", message: { a: 1 }, attributes: {} }),
      log(2, "info", "fine line"),
    );

    renderTab(<LogsTab />);

    expect(screen.getByText("fine line")).toBeTruthy();
  });
});
