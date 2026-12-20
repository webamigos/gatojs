import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  byTextContent,
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../__tests__/tab-test-kit";
import { CORE_TABS } from "..";
import { EmptyTab } from "../empty-tab";
import { ModulesTab } from "../modules";
import { SlotsTab } from "../slots";
import { DatabaseTab } from "../database";
import { LogsTab } from "../logs";
import { RequestsTab } from "../requests";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const componentOf = (id: string) =>
  CORE_TABS.find((tab) => tab.id === id)?.component;

const request = (
  seq: number,
  path: string,
  durationMs: number | null,
  status: number | null,
  requestId: string,
) =>
  entry(
    seq,
    "request",
    { method: "GET", path, route: null, status, type: "other", actionId: null },
    { requestId, durationMs },
  );

const queryData = (sql: string, durationMs: number) => ({
  sql,
  durationMs,
  target: null,
});

describe("tab registry", () => {
  it("maps database, requests and logs to the real tabs", () => {
    expect(componentOf("database")).toBe(DatabaseTab);
    expect(componentOf("requests")).toBe(RequestsTab);
    expect(componentOf("logs")).toBe(LogsTab);
  });

  it("maps modules and slots to their real tabs", () => {
    expect(componentOf("modules")).toBe(ModulesTab);
    expect(componentOf("slots")).toBe(SlotsTab);
  });

  it("leaves no core tab on the placeholder", () => {
    for (const tab of CORE_TABS) {
      expect(tab.component).not.toBe(EmptyTab);
    }
  });

  it("keeps the nine core tab ids in order", () => {
    expect(CORE_TABS.map((tab) => tab.id)).toEqual([
      "commands",
      "events",
      "context",
      "permissions",
      "database",
      "requests",
      "logs",
      "modules",
      "slots",
    ]);
  });
});

describe("Database tab details", () => {
  beforeEach(resetStore);

  it("carries the error tone on a refused row and the default tone on a query", () => {
    seed(
      entry(1, "tenant-scope", {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      }),
      entry(2, "query", queryData("SELECT 1", 2), { durationMs: 2 }),
    );

    renderTab(<DatabaseTab />);

    expect(
      screen
        .getByText("Member.findMany")
        .closest("[data-tone]")
        ?.getAttribute("data-tone"),
    ).toBe("error");
    expect(
      screen
        .getByText(byTextContent("SELECT 1"))
        .closest("[data-tone]")
        ?.getAttribute("data-tone"),
    ).toBe("default");
  });

  it("renders the duration and the reason only on rows that have them", () => {
    seed(
      entry(1, "query", queryData("SELECT 1", 7), { durationMs: 7 }),
      entry(2, "tenant-scope", {
        model: "Organization",
        operation: "findMany",
        outcome: "bypass",
        reason: "admin overview",
      }),
    );

    renderTab(<DatabaseTab />);

    expect(screen.getAllByText(/ ms$/)).toHaveLength(1);
    expect(screen.getByText("7 ms")).toBeTruthy();
    expect(screen.getByText("admin overview")).toBeTruthy();
  });

  it("adds a row when an entry arrives after the first render", () => {
    seed(entry(1, "query", queryData("SELECT first", 1)));
    renderTab(<DatabaseTab />);

    act(() => {
      seed(entry(2, "query", queryData("SELECT second", 1)));
    });

    expect(screen.getByText(byTextContent("SELECT first"))).toBeTruthy();
    expect(screen.getByText(byTextContent("SELECT second"))).toBeTruthy();
  });

  it("replaces the empty state when the first entry arrives", () => {
    renderTab(<DatabaseTab />);
    expect(screen.getByText("No queries recorded yet")).toBeTruthy();

    act(() => {
      seed(entry(1, "query", queryData("SELECT late", 1)));
    });

    expect(screen.queryByText("No queries recorded yet")).toBeNull();
    expect(screen.getByText(byTextContent("SELECT late"))).toBeTruthy();
  });
});

describe("Requests tab details", () => {
  beforeEach(resetStore);

  it("shows status and duration only on rows that have them", () => {
    seed(
      request(1, "/pl/complete", 14, 200, "r1"),
      request(2, "/pl/pending", null, null, "r2"),
    );

    renderTab(<RequestsTab />);

    expect(screen.getAllByText(/ ms$/)).toHaveLength(1);
    expect(screen.getAllByText("200")).toHaveLength(1);
  });

  it("shows the route only on rows that have one", () => {
    seed(
      entry(
        1,
        "request",
        {
          method: "GET",
          path: "/pl/dashboard",
          route: "/[locale]/dashboard",
          status: 200,
          type: "page",
          actionId: null,
        },
        { requestId: "r1", durationMs: 1 },
      ),
      request(2, "/pl/plain", 1, 200, "r2"),
    );

    renderTab(<RequestsTab />);

    expect(screen.getAllByText("/[locale]/dashboard")).toHaveLength(1);
  });

  it("switches the children when another request is selected", () => {
    seed(
      request(1, "/pl/a", 1, 200, "ra"),
      request(2, "/pl/b", 1, 200, "rb"),
      entry(3, "command", { key: "only.a" }, { requestId: "ra" }),
      entry(4, "command", { key: "only.b" }, { requestId: "rb" }),
    );

    renderTab(<RequestsTab />);
    fireEvent.click(screen.getByRole("button", { name: /GET \/pl\/a/ }));
    expect(screen.getByText("only.a")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /GET \/pl\/b/ }));

    expect(screen.getByText("only.b")).toBeTruthy();
    expect(screen.queryByText("only.a")).toBeNull();
  });

  it("shows the query and log entries of an opened request with their labels", () => {
    seed(
      request(1, "/pl/a", 1, 200, "ra"),
      entry(2, "query", queryData("SELECT child", 1), { requestId: "ra" }),
      entry(
        3,
        "log",
        { level: "info", message: "child log", attributes: {} },
        { requestId: "ra" },
      ),
    );

    renderTab(<RequestsTab />);
    fireEvent.click(screen.getByRole("button", { name: /GET \/pl\/a/ }));

    expect(screen.getByText("SELECT child")).toBeTruthy();
    expect(screen.getByText("child log")).toBeTruthy();
  });

  it("adds a request row and refreshes the opened children when entries arrive", () => {
    seed(request(1, "/pl/a", 1, 200, "ra"));
    renderTab(<RequestsTab />);
    fireEvent.click(screen.getByRole("button", { name: /GET \/pl\/a/ }));
    expect(screen.getByText("No related entries")).toBeTruthy();

    act(() => {
      seed(
        request(2, "/pl/b", 1, 200, "rb"),
        entry(3, "command", { key: "late.child" }, { requestId: "ra" }),
      );
    });

    expect(screen.getByText(byTextContent("GET /pl/b"))).toBeTruthy();
    expect(screen.getByText("late.child")).toBeTruthy();
    expect(screen.queryByText("No related entries")).toBeNull();
  });
});

describe("Logs tab details", () => {
  beforeEach(resetStore);

  const log = (
    seq: number,
    level: string,
    message: string,
    attributes: Record<string, unknown> = {},
  ) => entry(seq, "log", { level, message, attributes });

  it("selects the debug level by default and shows debug entries", () => {
    seed(log(1, "debug", "a debug line"), log(2, "error", "an error line"));

    renderTab(<LogsTab />);

    expect((screen.getByLabelText("Level") as HTMLSelectElement).value).toBe(
      "debug",
    );
    expect(screen.getByText("a debug line")).toBeTruthy();
    expect(screen.getByText("an error line")).toBeTruthy();
  });

  it("ignores an invalid level value and keeps the current filter", () => {
    seed(log(1, "info", "an info line"), log(2, "error", "an error line"));
    renderTab(<LogsTab />);
    fireEvent.change(screen.getByLabelText("Level"), {
      target: { value: "error" },
    });

    const select = screen.getByLabelText("Level") as HTMLSelectElement;
    const option = document.createElement("option");
    option.value = "bogus";
    select.appendChild(option);
    fireEvent.change(select, { target: { value: "bogus" } });

    expect(screen.getByText("an error line")).toBeTruthy();
    expect(screen.queryByText("an info line")).toBeNull();
    expect((screen.getByLabelText("Level") as HTMLSelectElement).value).toBe(
      "error",
    );
  });

  it("shows the attributes text only on rows that have attributes", () => {
    seed(
      log(1, "info", "with attributes", { userId: "u1" }),
      log(2, "info", "plain"),
    );

    renderTab(<LogsTab />);

    expect(screen.getByText('{"userId":"u1"}')).toBeTruthy();
    expect(document.querySelectorAll("code")).toHaveLength(1);
  });

  it("adds a log row when an entry arrives and respects the chosen level", () => {
    seed(log(1, "error", "first error"));
    renderTab(<LogsTab />);
    fireEvent.change(screen.getByLabelText("Level"), {
      target: { value: "warn" },
    });

    act(() => {
      seed(log(2, "info", "late info"), log(3, "warn", "late warn"));
    });

    expect(screen.getByText("first error")).toBeTruthy();
    expect(screen.getByText("late warn")).toBeTruthy();
    expect(screen.queryByText("late info")).toBeNull();
  });
});
