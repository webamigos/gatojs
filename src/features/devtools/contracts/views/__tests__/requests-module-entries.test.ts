import { describe, expect, it } from "vitest";
import { requestChildRow, requestRows } from "../requests";
import { entry } from "./test-entries";

const mcpRequest = (seq: number, requestId: string | null) =>
  entry(
    seq,
    "request",
    {
      method: "POST",
      path: "/api/mcp",
      route: "/api/mcp",
      status: 200,
      type: "route-handler",
      actionId: null,
    },
    { requestId },
  );

const toolCall = (seq: number, tool: string, requestId: string | null) =>
  entry(
    seq,
    "mcp.tool-call",
    {
      tool,
      client: "client-1",
      scope: "mcp:read",
      outcome: "ok",
      organizationId: "org-1",
      durationMs: 3,
    },
    { requestId },
  );

const titles = (...entries: Parameters<typeof requestRows>[0]) =>
  requestRows(entries).map(({ title }) => title);

describe("the label of an entry inside a request", () => {
  it.each([
    [
      "devtools.mail",
      { subject: "Welcome to Acme", to: "an*@example.com" },
      "Welcome to Acme",
    ],
    [
      "jobs.enqueue",
      { job: "webhooks.fan-out", organizationId: "org-1" },
      "webhooks.fan-out",
    ],
    [
      "devtools.service-call",
      {
        service: "crm",
        method: "GET",
        path: "/contacts/{id}",
        status: 200,
      },
      "crm · GET /contacts/{id}",
    ],
    [
      "mcp.tool-call",
      { tool: "account.report", client: "client-1", outcome: "ok" },
      "account.report",
    ],
  ])("of the kind %s says what it is", (kind, data, label) => {
    expect(requestChildRow(entry(3, kind, data))).toEqual({
      seq: 3,
      kind,
      label,
    });
  });

  it("of a kind the console does not know is still the kind", () => {
    expect(requestChildRow(entry(3, "crm.deal", { subject: "x" })).label).toBe(
      "crm.deal",
    );
  });
});

describe("the title of a request of an AI app", () => {
  it("names the tool", () => {
    expect(
      titles(mcpRequest(1, "r1"), toolCall(2, "account.report", "r1")),
    ).toEqual(["POST /api/mcp · account.report"]);
  });

  it("names the tool of its own request only", () => {
    expect(
      titles(
        mcpRequest(1, "r1"),
        mcpRequest(2, "r2"),
        mcpRequest(3, null),
        toolCall(4, "account.report", "r1"),
        toolCall(5, "account.list", null),
      ),
    ).toEqual([
      "POST /api/mcp",
      "POST /api/mcp",
      "POST /api/mcp · account.report",
    ]);
  });

  it("stays plain when the tool call cannot be read", () => {
    expect(
      titles(
        mcpRequest(1, "r1"),
        entry(2, "mcp.tool-call", null, { requestId: "r1" }),
        entry(
          3,
          "mcp.tool-call",
          { truncated: true, bytes: 40_000, preview: "{" },
          { requestId: "r1" },
        ),
      ),
    ).toEqual(["POST /api/mcp"]);
  });

  it("names the tool, not the command that the tool ran", () => {
    expect(
      titles(
        mcpRequest(1, "r1"),
        entry(2, "command", { key: "crm.rename" }, { requestId: "r1" }),
        toolCall(3, "crm.rename-deal", "r1"),
      ),
    ).toEqual(["POST /api/mcp · crm.rename-deal"]);
  });
});
