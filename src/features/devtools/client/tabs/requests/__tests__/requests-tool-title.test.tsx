import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../../__tests__/tab-test-kit";
import { RequestsTab } from "..";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

describe("the row of a request of an AI app", () => {
  beforeEach(resetStore);

  it("shows the tool next to the path", () => {
    seed(
      entry(
        1,
        "request",
        {
          method: "POST",
          path: "/api/mcp",
          route: null,
          status: 200,
          type: "route-handler",
          actionId: null,
        },
        { requestId: "r1" },
      ),
      entry(
        2,
        "mcp.tool-call",
        { tool: "account.report", outcome: "ok" },
        { requestId: "r1" },
      ),
    );

    renderTab(<RequestsTab />);

    expect(screen.getByRole("button").textContent).toContain(
      "POST /api/mcp · account.report",
    );
  });
});
