import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  byTextContent,
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../__tests__/tab-test-kit";
import { DatabaseTab } from "../database";
import { LogsTab } from "../logs";
import { RequestsTab } from "../requests";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const rowOf = (text: string, selector: string) =>
  screen.getByText(byTextContent(text)).closest(selector) as HTMLElement;

const childTexts = (element: HTMLElement) =>
  Array.from(element.children).map((child) => child.textContent);

const requestData = (
  path: string,
  overrides: Record<string, unknown> = {},
) => ({
  method: "GET",
  path,
  route: null,
  status: null,
  type: "other",
  actionId: null,
  ...overrides,
});

describe("Database tab row structure", () => {
  beforeEach(resetStore);

  it("renders exactly the elements of the fields a row has", () => {
    seed(
      entry(
        1,
        "query",
        { sql: "SELECT 1", durationMs: 7, target: null },
        { durationMs: 7 },
      ),
      entry(2, "tenant-scope", {
        model: "Organization",
        operation: "findMany",
        outcome: "bypass",
        reason: "admin overview",
      }),
      entry(3, "tenant-scope", {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      }),
    );

    renderTab(<DatabaseTab />);

    expect(childTexts(rowOf("SELECT 1", "button"))).toEqual([
      "SELECT 1",
      "7 ms",
    ]);
    expect(childTexts(rowOf("Organization.findMany", "button"))).toEqual([
      "Organization.findMany",
      "admin overview",
      "bypass",
    ]);
    expect(childTexts(rowOf("Member.findMany", "button"))).toEqual([
      "Member.findMany",
      "refused",
    ]);
  });
});

describe("Requests tab row structure", () => {
  beforeEach(resetStore);

  it("renders exactly the elements of the fields a request has", () => {
    seed(
      entry(1, "request", requestData("/pl/bare"), { requestId: "r1" }),
      entry(
        2,
        "request",
        requestData("/pl/full", {
          status: 200,
          route: "/[locale]/full",
          type: "page",
        }),
        { requestId: "r2", durationMs: 14 },
      ),
      entry(3, "request", requestData("/pl/status", { status: 404 }), {
        requestId: "r3",
      }),
      entry(4, "request", requestData("/pl/timed"), {
        requestId: "r4",
        durationMs: 3,
      }),
      entry(5, "request", requestData("/pl/routed", { route: "/api/x" }), {
        requestId: "r5",
      }),
    );

    renderTab(<RequestsTab />);

    expect(childTexts(rowOf("GET /pl/bare", "button"))).toEqual([
      "GET /pl/bare",
    ]);
    expect(childTexts(rowOf("GET /pl/full", "button"))).toEqual([
      "GET /pl/full",
      "/[locale]/full",
      "200",
      "14 ms",
    ]);
    expect(childTexts(rowOf("GET /pl/status", "button"))).toEqual([
      "GET /pl/status",
      "404",
    ]);
    expect(childTexts(rowOf("GET /pl/timed", "button"))).toEqual([
      "GET /pl/timed",
      "3 ms",
    ]);
    expect(childTexts(rowOf("GET /pl/routed", "button"))).toEqual([
      "GET /pl/routed",
      "/api/x",
    ]);
  });

  it("shows no details before any request is selected", () => {
    seed(
      entry(1, "request", requestData("/pl/a"), { requestId: "ra" }),
      entry(2, "command", { key: "only.a" }, { requestId: "ra" }),
    );

    renderTab(<RequestsTab />);

    const row = screen.getByRole("button", { name: /GET \/pl\/a/ });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("No related entries")).toBeNull();
    expect(screen.queryByText("only.a")).toBeNull();
    expect(row.closest("li")?.children).toHaveLength(1);
  });

  it("shows no children for a request without an id even when other entries have none", () => {
    seed(
      entry(1, "request", requestData("/pl/a")),
      entry(2, "command", { key: "orphan.command" }),
    );

    renderTab(<RequestsTab />);
    fireEvent.click(screen.getByRole("button", { name: /GET \/pl\/a/ }));

    expect(screen.getByText("No related entries")).toBeTruthy();
    expect(screen.queryByText("orphan.command")).toBeNull();
  });
});

describe("Logs tab level select", () => {
  beforeEach(resetStore);

  it("starts with the debug option selected", () => {
    seed(entry(1, "log", { level: "info", message: "m", attributes: {} }));

    renderTab(<LogsTab />);

    const select = screen.getByLabelText("Level") as HTMLSelectElement;
    expect(select.value).toBe("debug");
    expect(select.selectedIndex).toBe(0);
    expect(select.selectedOptions).toHaveLength(1);
    expect(select.selectedOptions[0].textContent).toBe("All levels");
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      "debug",
      "info",
      "warn",
      "error",
    ]);
  });
});
