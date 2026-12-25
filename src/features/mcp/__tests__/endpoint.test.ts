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
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { captureLogs, type LogCapture } from "@/test/logs";
import { answerCall, answerPreflight } from "../services/endpoint";
import { ALFA_ID, resetFlow, USER_ID } from "./connect-flow-fixture";
import { tokenFor } from "./mcp-token-fixture";

const CORRELATION_ID = "0190a000-0000-7000-8000-000000000001";
const HOLDER = {
  userId: USER_ID,
  clientId: "client-1",
  organizationId: ALFA_ID,
};
const TOOLS = [
  {
    module: "account",
    value: defineMcpTools("account", {
      "account.report": defineQueryTool({
        title: "Report",
        description: "Counts.",
        input: z.object({ note: z.string().optional() }),
        output: z.object({ total: z.number() }),
        run: () => ({ total: 3 }),
      }),
    }),
  },
];

let logs: LogCapture;

function callOf(note: string): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "account_report", arguments: { note } },
  });
}

async function call({
  token,
  body = callOf("short"),
  headers = {},
}: {
  token?: string;
  body?: string;
  headers?: Record<string, string>;
} = {}): Promise<Response> {
  return answerCall(
    new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "x-correlation-id": CORRELATION_ID,
        authorization: `Bearer ${token ?? (await tokenFor(HOLDER))}`,
        ...headers,
      },
      body,
    }),
    TOOLS,
    (principal, run) =>
      runWithRequestPrincipal(principal, () =>
        runInRequestOrganization(principal, run),
      ),
  );
}

function rowWith(outcome: string, durationMs: unknown = null) {
  return {
    organizationId: ALFA_ID,
    credentialType: "oauth_client",
    credentialId: "client-1",
    userId: USER_ID,
    operation: "account.report",
    method: null,
    status: null,
    outcome,
    reason: null,
    durationMs,
    correlationId: CORRELATION_ID,
    refusal: durationMs === null,
  };
}

beforeEach(() => {
  resetFlow();
  outside.rows.length = 0;
  outside.callsLeft = 1;
  outside.failureOfConsents = null;
  outside.hasConsent = true;
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

describe("a call with a valid token", () => {
  it("runs the tool and leaves one row", async () => {
    const response = await call();

    expect(response.status).toBe(200);
    expect(response.headers.get("x-correlation-id")).toBe(CORRELATION_ID);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toContain('"structuredContent":{"total":3}');
    expect(outside.rows).toEqual([rowWith("ok", expect.any(Number))]);
  });

  it.each<[string, () => void]>([
    [
      "the app has no consent any more",
      () => {
        outside.hasConsent = false;
      },
    ],
  ])("is forbidden when %s, and the log names the call", async (_l, change) => {
    change();

    const response = await call();

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden" });
    expect(outside.rows).toEqual([]);
    expect(logs.records).toMatchObject([
      {
        level: "info",
        message: "[MCP] The user of a valid token may not connect",
        attributes: { correlationId: CORRELATION_ID },
      },
    ]);
  });

  it("is a failure with a row when the grant cannot be read", async () => {
    outside.failureOfConsents = new Error("connection refused");

    const response = await call();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal" });
    expect(outside.rows).toEqual([rowWith("error")]);
    expect(logs.records).toMatchObject([
      {
        level: "error",
        message: "[MCP] Call failed",
        attributes: { correlationId: CORRELATION_ID },
      },
    ]);
  });
});

describe("a call over the limit of its app", () => {
  beforeEach(() => {
    outside.callsLeft = 0;
  });

  it("is refused with the time to wait, and its row names the tool", async () => {
    const response = await call();

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("30");
    expect(await response.json()).toEqual({ error: "rate_limited" });
    expect(outside.rows).toEqual([rowWith("rate_limited")]);
  });

  it("is not read past 65,536 bytes to find the name of the tool", async () => {
    const response = await call({ body: callOf("x".repeat(65_536)) });

    expect(response.status).toBe(429);
    expect(outside.rows).toEqual([]);
  });
});

describe("a call that is refused before its token counts", () => {
  it.each([
    ["from an origin not listed", { origin: "https://evil.example" }],
    ["to another host", { host: "evil.example" }],
  ])("%s is forbidden", async (_label, headers) => {
    const response = await call({ headers });

    expect(response.status).toBe(403);
    expect(outside.rows).toEqual([]);
  });

  it("with a bad token learns where to connect", async () => {
    const response = await call({ token: "bad" });

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      'resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"',
    );
  });
});

describe("a preflight", () => {
  it("names the origin only when it is listed", () => {
    const originIn = (origin: string) =>
      answerPreflight(
        new Request("http://localhost:3000/api/mcp", {
          method: "OPTIONS",
          headers: { origin },
        }),
      ).headers.get("access-control-allow-origin");

    expect(originIn("https://claude.ai")).toBe("https://claude.ai");
    expect(originIn("https://evil.example")).toBeNull();
  });
});
