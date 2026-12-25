import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/env", () => ({ env: {} }));
vi.mock("@/gato.config", () => ({ default: { app: { name: "Gato app" } } }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Test project", slug: "test-project" },
}));

import { runWithRequestPrincipal } from "@/shared/lib/auth/request-principal";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import type { McpToolRegistryInput } from "@/shared/lib/mcp-tools/types";
import { captureLogs, type LogCapture } from "@/test/logs";
import type { CallBody } from "../services/call-body";
import { answerProtocol } from "../services/protocol-handler";
import { toolCallOf } from "../services/tool-call";

const CORRELATION_ID = "0190a000-0000-7000-8000-000000000001";
const CALLER = {
  connection: {
    clientId: "client-1",
    userId: "user-1",
    organizationId: "organization-1",
    scopes: ["mcp:read"],
    issuedAtSeconds: 0,
  },
  correlationId: CORRELATION_ID,
};
const TOOLS: McpToolRegistryInput["tools"] = [
  {
    module: "account",
    value: defineMcpTools("account", {
      "account.report": defineQueryTool({
        title: "Report",
        description: "Counts.",
        input: z.object({}),
        output: z.object({}),
        run: () => ({}),
      }),
    }),
  },
];
const INITIALIZE = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1.0.0" },
  },
};

let logs: LogCapture;

function answerTo(
  body: CallBody,
  tools: McpToolRegistryInput["tools"] = [],
): Promise<Response> {
  const request = new Request("http://localhost:3000/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify(body.kind === "call" ? body.call : {}),
  });
  return runWithRequestPrincipal(
    {
      channel: "mcp",
      userId: "user-1",
      organizationId: "organization-1",
      accountRole: "user",
      credentialId: "client-1",
      scopes: ["mcp:read"],
      correlationId: CORRELATION_ID,
    },
    () =>
      answerProtocol(request, body, tools, {
        started: () => undefined,
        ended: () => undefined,
      }),
  );
}

async function messageIn(response: Response): Promise<unknown> {
  const text = await response.text();
  return JSON.parse(/^data: (.+)$/m.exec(text)?.[1] ?? text);
}

beforeEach(() => {
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

describe("a body that is not one call", () => {
  it.each([
    ["too-large", 413, "too_large"],
    ["timeout", 408, "timeout"],
    ["invalid", 400, "invalid_request"],
  ] as const)("of the kind %s gets %i", async (kind, status, error) => {
    const response = await answerTo({ kind });

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("a call that would leave a stream open", () => {
  it.each([
    [{ id: 7 }, 7],
    [{ id: "seven" }, "seven"],
    [{ id: 0 }, 0],
    [{ id: { nested: 1 } }, null],
    [{ id: true }, null],
    [{}, null],
  ])("with %j is a method that does not exist", async (sent, id) => {
    const response = await answerTo({
      kind: "call",
      call: { jsonrpc: "2.0", method: "subscriptions/listen", ...sent },
    });

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: "Method not found" },
    });
  });
});

describe("a client that starts with initialize", () => {
  it("learns the name of the project, without a session", async () => {
    const response = await answerTo({ kind: "call", call: INITIALIZE });

    expect(response.status).toBe(200);
    expect(response.headers.has("mcp-session-id")).toBe(false);
    expect(await messageIn(response)).toMatchObject({
      id: 1,
      result: {
        protocolVersion: "2025-06-18",
        serverInfo: { name: "test-project", version: "1.0.0" },
        capabilities: { tools: {} },
        instructions: expect.stringContaining("Gato app"),
      },
    });
  });
});

describe("a failure on the way to a tool", () => {
  it("leaves one line for the operator when the SDK refuses the call", async () => {
    const response = await answerTo({ kind: "call", call: { method: 5 } });

    expect(response.status).toBe(400);
    expect(logs.records).toMatchObject([
      {
        level: "warn",
        message: "[MCP] The SDK refused or failed a request",
        attributes: {
          correlationId: CORRELATION_ID,
          err: expect.stringMatching(/Error$/),
        },
      },
    ]);
  });

  it("says why the tools could not be prepared", async () => {
    const response = await answerTo({ kind: "call", call: INITIALIZE }, [
      { module: "account" },
    ] as unknown as McpToolRegistryInput["tools"]);

    expect(response.status).toBe(500);
    expect(logs.records.filter(({ level }) => level === "error")).toMatchObject(
      [
        {
          message: "[MCP] The tools could not be prepared",
          attributes: { correlationId: CORRELATION_ID },
        },
      ],
    );
  });
});

describe("the tool a call is recorded for", () => {
  function operationOf(call: object): string | undefined {
    return toolCallOf({ kind: "call", call }, TOOLS, CALLER)?.operation;
  }

  it("is the key of the named tool", () => {
    expect(
      toolCallOf(
        {
          kind: "call",
          call: { method: "tools/call", params: { name: "account_report" } },
        },
        TOOLS,
        CALLER,
      ),
    ).toEqual({ ...CALLER, operation: "account.report" });
  });

  it.each([
    ["a tool nobody declares", { name: "account_other" }],
    ["the key instead of the wire name", { name: "account.report" }],
    ["a name that is not text", { name: 5 }],
    ["no name", {}],
    ["no parameters", undefined],
  ])("is unknown for %s", (_label, params) => {
    expect(operationOf({ method: "tools/call", params })).toBe("unknown");
  });

  it("does not exist for another method or a body without a call", () => {
    expect(operationOf({ method: "tools/list" })).toBeUndefined();
    expect(toolCallOf({ kind: "too-large" }, TOOLS, CALLER)).toBeNull();
    expect(toolCallOf({ kind: "invalid" }, TOOLS, CALLER)).toBeNull();
  });
});
