import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/env", () => ({ env: {} }));

import { NoOrganizationError } from "@/shared/lib/auth/org-context";
import { ModuleAccessDeniedError } from "@/shared/lib/auth/module-access-denied-error";
import { runWithRequestPrincipal } from "@/shared/lib/auth/request-principal";
import { defineQueryTool } from "@/shared/lib/mcp-tools/define-mcp-tools";
import type { RegisteredMcpTool } from "@/shared/lib/mcp-tools/types";
import { DomainError } from "@/shared/utils/error-handling";
import { captureLogs, type LogCapture } from "@/test/logs";
import type { ToolCallReport } from "../services/call-recorder";
import { callCorrelationId } from "../services/call-correlation-id";
import { callTool, listedTool } from "../services/tool-adapter";

const CORRELATION_ID = "0190a000-0000-7000-8000-000000000001";
const NOT_AVAILABLE = "This tool is not available to you in this organization";

let run: (input: unknown) => { total?: number };
let logs: LogCapture;

const reportTool: RegisteredMcpTool = {
  key: "account.report",
  wireName: "account_report",
  module: "account",
  definition: defineQueryTool({
    title: "Report",
    description: "Counts.",
    input: z
      .object({
        note: z.string().optional(),
        limit: z.number().default(50),
        range: z.object({ from: z.string() }).optional(),
      })
      .refine(({ note }) => note !== "forbidden", "The note is not allowed"),
    output: z.object({ total: z.number().default(0) }),
    run: (input) => run(input),
  }),
};

async function called(sent: unknown) {
  const reported: unknown[] = [];
  const report: ToolCallReport = {
    started: () => reported.push("started"),
    ended: (end) => reported.push(end),
  };
  const result = await runWithRequestPrincipal(
    {
      channel: "mcp",
      userId: "user-1",
      organizationId: "organization-1",
      accountRole: "user",
      credentialId: "client-1",
      scopes: ["mcp:read"],
      correlationId: CORRELATION_ID,
    },
    () => callTool(reportTool, sent, report),
  );
  return { result, reported };
}

function refusal(text: string) {
  return {
    content: [{ type: "text", text }],
    isError: true,
    _meta: { correlationId: "0190a000-0000-7000-8000-000000000001" },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] });
  vi.advanceTimersByTime(1000);
  run = () => {
    vi.advanceTimersByTime(250);
    return { total: 3 };
  };
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
  vi.useRealTimers();
});

describe("a tool in the list for a client", () => {
  it("has its wire name, its texts and what it takes and gives", () => {
    expect(listedTool(reportTool)).toEqual({
      name: "account_report",
      title: "Report",
      description: "Counts.",
      inputSchema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          note: { type: "string" },
          limit: { default: 50, type: "number" },
          range: {
            type: "object",
            properties: { from: { type: "string" } },
            required: ["from"],
          },
        },
      },
      outputSchema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          total: { default: 0, type: "number" },
          truncated: { type: "boolean" },
        },
        required: ["total"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    });
  });
});

describe("a call of a tool", () => {
  it("gives the result as text and as data, with the time it took", async () => {
    expect(await called({ limit: 5 })).toEqual({
      result: {
        content: [{ type: "text", text: '{"total":3}' }],
        structuredContent: { total: 3 },
        _meta: { correlationId: "0190a000-0000-7000-8000-000000000001" },
      },
      reported: ["started", { outcome: "ok", durationMs: 250 }],
    });
  });

  it("without arguments gets the defaults", async () => {
    const inputs: unknown[] = [];
    run = (input) => {
      inputs.push(input);
      return {};
    };

    await called(undefined);

    expect(inputs).toEqual([{ limit: 50 }]);
  });

  it.each([
    [
      "a field",
      { limit: "5" },
      "Invalid input: limit: Invalid input: expected number, received string",
    ],
    [
      "a field inside a field",
      { range: {} },
      "Invalid input: range.from: Invalid input: expected string, received undefined",
    ],
    [
      "the whole input",
      { note: "forbidden" },
      "Invalid input: The note is not allowed",
    ],
  ])("names %s that is wrong, and has no time", async (_label, sent, text) => {
    expect(await called(sent)).toEqual({
      result: refusal(text),
      reported: ["started", { outcome: "invalid_input", durationMs: null }],
    });
  });

  it.each([
    ["the module", new ModuleAccessDeniedError("account")],
    ["the organization", new NoOrganizationError()],
  ])("says the tool is not available because of %s", async (_label, error) => {
    run = () => {
      throw error;
    };

    expect(await called({})).toEqual({
      result: refusal(NOT_AVAILABLE),
      reported: ["started", { outcome: "denied", durationMs: 0 }],
    });
    expect(logs.records).toMatchObject([
      {
        level: "info",
        message: "[MCP] Tool refused the caller",
        attributes: { correlationId: CORRELATION_ID, tool: "account.report" },
      },
    ]);
  });

  it("gives the text of a declared error to the user", async () => {
    run = () => {
      throw new DomainError("detail", { code: "mcp.not-connected" });
    };

    const { result, reported } = await called({});

    expect(result).toEqual(
      refusal("Ta aplikacja AI nie jest połączona w tej organizacji."),
    );
    expect(reported).toEqual(["started", { outcome: "failed", durationMs: 0 }]);
    expect(logs.records).toMatchObject([
      {
        level: "info",
        message: "[MCP] Tool ended with an error for the user",
        attributes: {
          correlationId: CORRELATION_ID,
          tool: "account.report",
          code: "mcp.not-connected",
        },
      },
    ]);
  });

  it.each([
    ["an unknown error", new Error("secret detail")],
    ["an error without a code", new DomainError("secret detail")],
    [
      "a code without a text",
      new DomainError("secret detail", { code: "mcp.no-such-code" }),
    ],
  ])("gives only a reference for %s", async (_label, error) => {
    run = () => {
      throw error;
    };

    expect(await called({})).toEqual({
      result: refusal(
        "The operation failed. Reference: 0190a000-0000-7000-8000-000000000001",
      ),
      reported: ["started", { outcome: "error", durationMs: 0 }],
    });
    expect(logs.records).toMatchObject([
      {
        level: "error",
        message: "[MCP] Tool failed",
        attributes: { correlationId: CORRELATION_ID, tool: "account.report" },
      },
    ]);
  });
});

describe("the correlation id outside a call", () => {
  it("does not exist", () => {
    expect(callCorrelationId()).toBeUndefined();
  });
});
