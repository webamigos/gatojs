import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { outside } = vi.hoisted(() => {
  process.env.APP_URL = "http://localhost:3000";
  return {
    outside: {
      rows: [] as unknown[],
      callsLeft: 1,
      failureOfConsents: null as Error | null,
      hasConsent: true,
    },
  };
});

vi.mock("@/gato.config", () => ({ default: { app: { name: "Gato app" } } }));
vi.mock("@/env", () => ({
  env: {
    APP_URL: "http://localhost:3000",
    MCP_ALLOWED_ORIGINS: ["https://claude.ai"],
    MCP_RATE_LIMIT_PER_MINUTE: 2,
    MULTI_ORG: false,
  },
}));
vi.mock("@/shared/lib/auth", () => import("./memory-auth-fixture"));
vi.mock("@/shared/lib/rate-limit/api-limiters", () => {
  const consume = async () => ({
    allowed: outside.callsLeft > 0,
    remaining: 0,
    resetSeconds: 30,
  });
  const peek = async () => ({ allowed: true, remaining: 1, resetSeconds: 60 });
  return {
    addressLimiter: () => ({ peek, consume }),
    credentialLimiter: () => ({ peek, consume }),
  };
});
vi.mock("@/shared/lib/call-log", () => ({
  callLogSettled: async () => undefined,
  recordCall: (row: unknown) => {
    outside.rows.push(row);
  },
}));
vi.mock("@/shared/lib/prisma", async () => {
  const { flowPrisma } = await import("./connect-flow-fixture");
  const account = { id: "user", banned: false, banExpires: null };
  const prisma = {
    ...flowPrisma,
    user: { findUnique: async () => account },
    organization: { findUnique: async () => ({ timezone: null }) },
    oauthConsent: {
      findFirst: async () => {
        if (outside.failureOfConsents !== null) {
          throw outside.failureOfConsents;
        }
        return outside.hasConsent ? { user: { role: "user" } } : null;
      },
    },
    $transaction: async () => undefined,
  };
  return { prisma, authPrisma: prisma };
});

import { runWithRequestPrincipal } from "@/shared/lib/auth/request-principal";
import { NoOrganizationError } from "@/shared/lib/auth/org-context";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { captureLogs, type LogCapture } from "@/test/logs";
import { answerCall } from "../services/endpoint";
import { ALFA_ID, resetFlow, USER_ID } from "./connect-flow-fixture";
import { tokenFor } from "./mcp-token-fixture";

const HOLDER = {
  userId: USER_ID,
  clientId: "client-1",
  organizationId: ALFA_ID,
};
const COMMON = {
  tool: "account.report",
  client: "client-1",
  scope: "mcp:read offline_access",
  organizationId: ALFA_ID,
};

const tool: { run: () => unknown } = { run: () => undefined };

const TOOLS = [
  {
    module: "account",
    value: defineMcpTools("account", {
      "account.report": defineQueryTool({
        title: "Report",
        description: "Counts.",
        input: z.object({ note: z.string().optional() }),
        output: z.object({ text: z.string() }),
        run: () => tool.run() as { text: string },
      }),
    }),
  },
];

let recorded: { kind: string; data: unknown }[];
let logs: LogCapture;

async function send(method: string, params: unknown): Promise<Response> {
  return answerCall(
    new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        authorization: `Bearer ${await tokenFor(HOLDER)}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    TOOLS,
    (principal, run) =>
      runWithRequestPrincipal(principal, () =>
        runInRequestOrganization(principal, run),
      ),
  );
}

async function callTool(
  name = "account_report",
  sent: unknown = { note: "private-argument" },
): Promise<string> {
  const response = await send("tools/call", { name, arguments: sent });
  return response.text();
}

beforeEach(() => {
  resetFlow();
  outside.rows.length = 0;
  outside.callsLeft = 1;
  outside.failureOfConsents = null;
  outside.hasConsent = true;
  tool.run = () => ({ text: "private-result" });
  recorded = [];
  logs = captureLogs();
  installDevtoolsSink(
    { record: (kind, data) => recorded.push({ kind, data }) },
    () => undefined,
  );
});

afterEach(() => {
  removeDevtoolsSink();
  logs.restore();
});

function toolCalls() {
  return recorded.filter(({ kind }) => kind === "mcp.tool-call");
}

describe("a tool call in the dev console", () => {
  it("that succeeds is one entry with who called what, without what was sent and got", async () => {
    expect(await callTool()).toContain("private-result");

    expect(toolCalls()).toEqual([
      {
        kind: "mcp.tool-call",
        data: { ...COMMON, outcome: "ok", durationMs: expect.any(Number) },
      },
    ]);
    expect(JSON.stringify(toolCalls())).not.toMatch(/private|note/);
  });

  it("whose tool fails is an error, without the message", async () => {
    tool.run = () => {
      throw new Error("private-detail");
    };

    await callTool();

    expect(toolCalls()).toEqual([
      {
        kind: "mcp.tool-call",
        data: { ...COMMON, outcome: "error", durationMs: expect.any(Number) },
      },
    ]);
    expect(JSON.stringify(toolCalls())).not.toContain("private");
  });

  it("for a tool that does not exist is unknown-tool, without the name that was sent", async () => {
    await callTool("private_name");

    expect(toolCalls()).toEqual([
      {
        kind: "mcp.tool-call",
        data: {
          ...COMMON,
          tool: "unknown",
          outcome: "unknown-tool",
          durationMs: null,
        },
      },
    ]);
    expect(JSON.stringify(toolCalls())).not.toContain("private");
  });

  it("that the tool refuses is refused", async () => {
    tool.run = () => {
      throw new NoOrganizationError();
    };

    await callTool();

    expect(toolCalls()).toEqual([
      {
        kind: "mcp.tool-call",
        data: { ...COMMON, outcome: "refused", durationMs: expect.any(Number) },
      },
    ]);
  });

  it("with a wrong input is refused, without the input", async () => {
    await callTool("account_report", { note: 424_242 });

    expect(toolCalls()).toEqual([
      {
        kind: "mcp.tool-call",
        data: { ...COMMON, outcome: "refused", durationMs: null },
      },
    ]);
    expect(JSON.stringify(toolCalls())).not.toContain("424242");
  });

  it("over the limit of its app is refused", async () => {
    outside.callsLeft = 0;

    await callTool();

    expect(toolCalls()).toEqual([
      {
        kind: "mcp.tool-call",
        data: { ...COMMON, outcome: "refused", durationMs: null },
      },
    ]);
  });

  it("whose grant cannot be read is an error", async () => {
    outside.failureOfConsents = new Error("connection refused");

    await callTool();

    expect(toolCalls()).toEqual([
      {
        kind: "mcp.tool-call",
        data: { ...COMMON, outcome: "error", durationMs: null },
      },
    ]);
  });
});

describe("a request for the list of tools", () => {
  it("is no tool call", async () => {
    await (await send("tools/list", {})).text();

    expect(toolCalls()).toEqual([]);
  });
});

describe("a dev console that fails or is off", () => {
  it("does not change the answer or the call log when it fails", async () => {
    removeDevtoolsSink();
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      () => undefined,
    );

    expect(await callTool()).toContain("private-result");
    expect(outside.rows).toMatchObject([{ outcome: "ok" }]);
  });

  it("does not change the answer when it is off", async () => {
    removeDevtoolsSink();

    expect(await callTool()).toContain("private-result");
    expect(recorded).toEqual([]);
  });
});
