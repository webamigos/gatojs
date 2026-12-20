import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../../__tests__/tab-test-kit";
import { RequestsTab } from "..";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const request = (seq: number, data: Record<string, unknown>) =>
  entry(
    seq,
    "request",
    {
      method: "GET",
      path: "/dashboard",
      route: null,
      status: 200,
      type: "other",
      actionId: null,
      ...data,
    },
    { requestId: "r1", durationMs: 4 },
  );

const toneOf = (element: HTMLElement) =>
  element.closest("[data-tone]")?.getAttribute("data-tone");

const requestRow = (path: string) =>
  screen.getByRole("button", { name: new RegExp(path) });

describe("RequestsTab method badge", () => {
  beforeEach(resetStore);

  it("shows GET as an info badge followed by the path", () => {
    seed(request(1, {}));

    renderTab(<RequestsTab />);

    const row = requestRow("/dashboard");
    const method = within(row).getByText("GET");
    const path = within(row).getByText("/dashboard");
    expect(toneOf(method)).toBe("info");
    expect(
      method.compareDocumentPosition(path) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    ["POST", "success"],
    ["PATCH", "warning"],
    ["PUT", "warning"],
    ["DELETE", "destructive"],
    ["OPTIONS", "secondary"],
  ])("colours a %s badge as %s", (method, tone) => {
    seed(request(1, { method, path: "/api/items" }));

    renderTab(<RequestsTab />);

    expect(toneOf(within(requestRow("/api/items")).getByText(method))).toBe(
      tone,
    );
  });

  it("keeps the command key of a server action next to the path", () => {
    seed(
      request(1, {
        method: "POST",
        path: "/en/users",
        type: "action",
        actionId: "4003abc",
      }),
      entry(2, "command", { key: "users.create" }, { requestId: "r1" }),
    );

    renderTab(<RequestsTab />);

    const row = requestRow("/en/users");
    expect(toneOf(within(row).getByText("POST"))).toBe("success");
    expect(row.textContent).toContain("/en/users");
    expect(row.textContent).toContain("users.create");
  });
});

describe("RequestsTab child kind badge", () => {
  beforeEach(resetStore);

  it.each([
    [
      "query",
      { sql: "SELECT 1", durationMs: 1, target: null },
      "Query",
      "cyan",
    ],
    ["command", { key: "users.ban" }, "Command", "violet"],
    ["event", { name: "user.banned" }, "Event", "info"],
    ["permission", { key: "users.manage" }, "Permission", "success"],
    [
      "tenant-scope",
      {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      },
      "Tenant scope",
      "warning",
    ],
    [
      "log",
      { level: "info", message: "hello", attributes: {} },
      "Log",
      "secondary",
    ],
    [
      "context",
      { outcome: "ok", organizationId: "org-1" },
      "Context",
      "outline",
    ],
  ])("colours a %s child badge", (kind, data, badge, tone) => {
    seed(request(1, {}), entry(2, kind, data, { requestId: "r1" }));

    renderTab(<RequestsTab />);
    fireEvent.click(requestRow("/dashboard"));

    expect(toneOf(screen.getByText(badge))).toBe(tone);
  });
});
