import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import {
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../../__tests__/tab-test-kit";
import { CORE_TABS } from "../..";
import { RequestsTab } from "..";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const request = (seq: number, status: number | null) =>
  entry(seq, "request", {
    method: "GET",
    path: "/api/items",
    route: null,
    status,
    type: "other",
    actionId: null,
  });

const errorCount = (entries: DevtoolsEntry[]) =>
  CORE_TABS.find(({ id }) => id === "requests")?.errorCount?.(entries);

describe("the status badge of a request", () => {
  beforeEach(resetStore);

  it.each([
    [200, "info"],
    [299, "info"],
    [300, "secondary"],
    [304, "secondary"],
    [399, "secondary"],
    [400, "warning"],
    [404, "warning"],
    [499, "warning"],
    [500, "destructive"],
    [599, "destructive"],
  ])("of %i is %s", (status, tone) => {
    seed(request(1, status));

    renderTab(<RequestsTab />);

    const badge = screen.getByLabelText(`Status ${status}`);
    expect(badge.textContent).toBe(String(status));
    expect(badge.getAttribute("data-tone")).toBe(tone);
  });
});

describe("the error count of the Requests tab", () => {
  it("counts the answers from 500 up and nothing below", () => {
    expect(
      errorCount([
        request(1, 200),
        request(2, 302),
        request(3, 400),
        request(4, 404),
        request(5, 499),
        request(6, 500),
        request(7, 503),
        request(8, null),
      ]),
    ).toBe(2);
  });

  it("is zero for requests of the caller's fault only", () => {
    expect(errorCount([request(1, 404), request(2, 422)])).toBe(0);
  });

  it("ignores other kinds and entries without readable data", () => {
    expect(
      errorCount([
        entry(1, "command", { status: 500 }),
        entry(2, "request", null),
        entry(3, "request", { truncated: true, bytes: 40_000, preview: "{" }),
      ]),
    ).toBe(0);
  });
});
