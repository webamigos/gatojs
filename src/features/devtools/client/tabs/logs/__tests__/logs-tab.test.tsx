import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../../__tests__/tab-test-kit";
import { LogsTab } from "..";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const log = (
  seq: number,
  level: string,
  message: string,
  attributes: Record<string, unknown> = {},
  overrides = {},
) => entry(seq, "log", { level, message, attributes }, overrides);

const chooseLevel = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("LogsTab", () => {
  beforeEach(resetStore);

  it("shows the empty state when nothing was recorded", () => {
    renderTab(<LogsTab />);

    expect(screen.getByText("No logs recorded yet")).toBeTruthy();
  });

  it("shows the empty state in Polish", () => {
    renderTab(<LogsTab />, { locale: "pl" });

    expect(screen.getByText("Brak zapisanych logów")).toBeTruthy();
  });

  it("shows every level by default", () => {
    seed(
      log(1, "debug", "a debug line"),
      log(2, "info", "an info line"),
      log(3, "warn", "a warn line"),
      log(4, "error", "an error line"),
    );

    renderTab(<LogsTab />);

    for (const message of [
      "a debug line",
      "an info line",
      "a warn line",
      "an error line",
    ]) {
      expect(screen.getByText(message)).toBeTruthy();
    }
  });

  it("keeps warn and error and hides debug and info for the warn level", () => {
    seed(
      log(1, "debug", "a debug line"),
      log(2, "info", "an info line"),
      log(3, "warn", "a warn line"),
      log(4, "error", "an error line"),
    );

    renderTab(<LogsTab />);
    chooseLevel("Level", "warn");

    expect(screen.getByText("a warn line")).toBeTruthy();
    expect(screen.getByText("an error line")).toBeTruthy();
    expect(screen.queryByText("a debug line")).toBeNull();
    expect(screen.queryByText("an info line")).toBeNull();
  });

  it("filters by level through the Polish label", () => {
    seed(log(1, "info", "an info line"), log(2, "error", "an error line"));

    renderTab(<LogsTab />, { locale: "pl" });
    chooseLevel("Poziom", "error");

    expect(screen.getByText("an error line")).toBeTruthy();
    expect(screen.queryByText("an info line")).toBeNull();
  });

  it("says no logs match when the level hides every entry", () => {
    seed(log(1, "info", "an info line"));

    renderTab(<LogsTab />);
    chooseLevel("Level", "error");

    expect(screen.getByText("No logs at this level")).toBeTruthy();
    expect(screen.queryByText("No logs recorded yet")).toBeNull();
  });

  it("says no logs match in Polish", () => {
    seed(log(1, "info", "an info line"));

    renderTab(<LogsTab />, { locale: "pl" });
    chooseLevel("Poziom", "error");

    expect(screen.getByText("Brak logów na tym poziomie")).toBeTruthy();
  });

  it("shows a password attribute as [REDACTED] and never the value", () => {
    seed(log(1, "error", "login failed", { password: "hunter2" }));

    const { container } = renderTab(<LogsTab />);

    expect(screen.getByText("login failed")).toBeTruthy();
    expect(container.textContent).toContain("[REDACTED]");
    expect(container.textContent).not.toContain("hunter2");
  });

  it("does not list entries of other tabs", () => {
    seed(entry(1, "command", { key: "users.ban" }));

    renderTab(<LogsTab />);

    expect(screen.queryByText("users.ban")).toBeNull();
    expect(screen.getByText("No logs recorded yet")).toBeTruthy();
  });

  it("shows only the logs of this page when this page only is on", () => {
    seed(
      log(1, "info", "from settings", {}, { page: "/pl/settings" }),
      log(2, "info", "from dashboard", {}, { page: "/pl/dashboard" }),
    );

    renderTab(<LogsTab />, { view: { frozen: null, thisPageOnly: true } });

    expect(screen.getByText("from dashboard")).toBeTruthy();
    expect(screen.queryByText("from settings")).toBeNull();
  });
});
