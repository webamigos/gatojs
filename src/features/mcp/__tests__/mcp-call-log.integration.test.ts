import { inspect } from "node:util";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { afterTasks } = vi.hoisted(() => ({
  afterTasks: [] as (() => unknown)[],
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => {
    afterTasks.push(task);
  },
}));
vi.mock("@/gato.config", async () => {
  const { modulesOfTheTestTools } = await import("./optional-modules-fixture");
  return {
    default: {
      app: { name: "Gato app" },
      security: { requestTenantGuard: "error" },
      modules: modulesOfTheTestTools(),
    },
  };
});
vi.mock("@/shared/config/project", () => ({
  project: { name: "Gato Project", slug: "gato-project" },
}));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { withFailures } = await import("./failing-database-fixture");
  const { withSeenQueries } = await import("@/test/integration/query-scopes");
  const failing = withFailures(await importOriginal());
  return withSeenQueries(
    failing as unknown as Parameters<typeof withSeenQueries>[0],
  );
});

import { moduleMcpTools } from "@/mcp-tools.generated";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { NoOrganizationError } from "@/shared/lib/auth/org-context";
import { flushCallLog } from "@/shared/lib/call-log";
import { existingCallLog } from "@/shared/lib/call-log/shared-call-log";
import { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { captureLogs, type LogCapture } from "@/test/logs";
import { answerCall } from "../services/endpoint";
import {
  ANNA,
  removeMember,
  signedIn,
  type World,
} from "./consent-world-fixture";
import { failingDatabase } from "./failing-database-fixture";
import { storedCalls } from "./mcp-call-log-fixture";
import {
  askMcp,
  callTool,
  GENERATIONS,
  rpcAnswerOf,
  sendRpc,
} from "./mcp-client-fixture";
import {
  callMcp,
  loadRoute,
  requestTo,
  seedWorldOfTheEndpoint,
} from "./mcp-route-fixture";
import { tokenFor, type Holder } from "./mcp-token-fixture";
import { report, resetTools, toolRuns } from "./mcp-tools-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const CID = "0190a000-0000-7000-8000-000000000001";
const CID_2 = "0190a000-0000-7000-8000-000000000002";
const CID_3 = "0190a000-0000-7000-8000-000000000003";
const WITH_CID = { headers: { "x-correlation-id": CID } };
const NEW_CLIENT_META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "1.0.0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

let world: World;
let clientId: string;
let basia: Holder;
let anna: Holder;
let token: string;
let logs: LogCapture;

// WHY: this file reads the rows of every organization, and that read has a line of its own.
function everythingLogged(): string {
  return inspect(
    logs.records.filter(
      ({ message }) =>
        message !==
        "Query without organization filter inside withoutTenantScope",
    ),
    { depth: 20, maxArrayLength: null, maxStringLength: null },
  );
}

function linesOfTheEndpoint() {
  return logs.records.filter(({ message }) => message.startsWith("[MCP]"));
}

function failWith(error: unknown): void {
  report.run = () => {
    throw error;
  };
}

async function rawCall(
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<Response> {
  const request = requestTo("POST", {
    token,
    body: JSON.stringify(body),
    headers: { "mcp-name": "account_list", ...headers },
  });
  return (await loadRoute()).POST(request);
}

beforeEach(async () => {
  resetTools();
  world = await seedWorldOfTheEndpoint();
  clientId = await registeredClientId();
  basia = { userId: world.basiaId, clientId, organizationId: world.alfaId };
  anna = { ...basia, userId: world.annaId };
  await storeConsent(basia);
  await storeConsent(anna);
  token = await tokenFor(basia);
  afterTasks.length = 0;
  seenQueries.length = 0;
  logs = captureLogs();
});

afterEach(() => {
  failingDatabase.model = null;
  logs.restore();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a call that succeeds", () => {
  it.each(GENERATIONS)(
    "of a client of %s is one row of its user, app and organization",
    async (generation) => {
      await callTool(token, "account_list", {}, { generation, ...WITH_CID });

      const rows = await storedCalls();

      expect(rows).toEqual([
        {
          organizationId: world.alfaId,
          credentialType: "oauth_client",
          credentialId: clientId,
          userId: world.basiaId,
          operation: "account.list",
          method: null,
          status: null,
          outcome: "ok",
          reason: null,
          durationMs: expect.any(Number),
          count: 1,
          correlationId: CID,
        },
      ]);
    },
  );

  it.each(GENERATIONS)(
    "of a client of %s says how long the tool took",
    async (generation) => {
      vi.useFakeTimers({ toFake: ["performance"] });
      report.run = async () => {
        vi.advanceTimersByTime(250);
        await prisma.user.count();
        return { items: [], total: 0 };
      };

      await callTool(token, "account_report", {}, { generation });

      expect(await storedCalls()).toMatchObject([
        { outcome: "ok", durationMs: 250 },
      ]);
    },
  );

  it("is never added up with an equal one", async () => {
    await callTool(token, "account_list");
    await callTool(token, "account_list");

    expect(await storedCalls()).toMatchObject([
      { outcome: "ok", count: 1 },
      { outcome: "ok", count: 1 },
    ]);
  });

  it("has in its row the id that the caller got when it sent none", async () => {
    const response = await sendRpc(
      "2026-07-28",
      "tools/call",
      { name: "account_list" },
      { token },
    );
    const { result } = await rpcAnswerOf(response);
    const [row] = await storedCalls();

    expect(row?.correlationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers.get("x-correlation-id")).toBe(row?.correlationId);
    expect(result?._meta).toMatchObject({ correlationId: row?.correlationId });
  });
});

describe("a tool that does not exist or is hidden", () => {
  it.each(GENERATIONS)(
    "is denied to a client of %s, and only the key of a real tool is kept",
    async (generation) => {
      const options = { generation, ...WITH_CID };
      await callTool(token, "tajna-nazwa", {}, options);
      await callTool(token, "dashboard_list", {}, options);

      const common = {
        organizationId: world.alfaId,
        credentialType: "oauth_client",
        credentialId: clientId,
        userId: world.basiaId,
        method: null,
        status: null,
        outcome: "denied",
        reason: null,
        durationMs: null,
        count: 1,
        correlationId: CID,
      };
      expect(await storedCalls()).toEqual([
        { ...common, operation: "unknown" },
        { ...common, operation: "dashboard.list" },
      ]);
      expect(everythingLogged()).not.toContain("tajna-nazwa");
    },
  );

  it("leaves two rows for ten made-up names, however they look", async () => {
    for (const name of [
      "constructor",
      "__proto__",
      "toString",
      "",
      "account.list",
      "ACCOUNT_LIST",
      "basia@example.com",
      "account_list ",
      "nope",
      "x".repeat(5000),
    ]) {
      await callTool(token, name, {}, { generation: "2025-06-18" });
    }

    const rows = await storedCalls();

    expect(
      rows.map(({ operation, outcome, count }) => ({
        operation,
        outcome,
        count,
      })),
    ).toEqual([
      { operation: "unknown", outcome: "denied", count: 1 },
      { operation: "unknown", outcome: "denied", count: 9 },
    ]);
  });
});

describe("a call with a wrong input", () => {
  it.each(GENERATIONS)(
    "of a client of %s is recorded with the tool it named",
    async (generation) => {
      await callTool(
        token,
        "account_list",
        { limit: 101 },
        { generation, ...WITH_CID },
      );

      expect(await storedCalls()).toEqual([
        {
          organizationId: world.alfaId,
          credentialType: "oauth_client",
          credentialId: clientId,
          userId: world.basiaId,
          operation: "account.list",
          method: null,
          status: null,
          outcome: "invalid_input",
          reason: null,
          durationMs: null,
          count: 1,
          correlationId: CID,
        },
      ]);
      expect(toolRuns).toEqual([]);
    },
  );

  it.each(GENERATIONS)(
    "that the SDK refuses before any tool of the app sees it is recorded for %s too",
    async (generation) => {
      await callTool(token, "account_list", "tajna-wartosc", { generation });
      await askMcp("tools/call", {}, { token }, generation);
      await askMcp("tools/call", { name: 5 }, { token }, generation);

      const rows = await storedCalls();

      expect(
        rows.map(({ operation, outcome, count }) => ({
          operation,
          outcome,
          count,
        })),
      ).toEqual([
        { operation: "account.list", outcome: "invalid_input", count: 1 },
        { operation: "unknown", outcome: "invalid_input", count: 1 },
        { operation: "unknown", outcome: "invalid_input", count: 1 },
      ]);
      expect(toolRuns).toEqual([]);
    },
  );

  it.each<[string, Record<string, unknown>, Record<string, string>, number]>([
    ["without an id, which nobody answers", {}, {}, 202],
    ["with an empty id", { id: null }, {}, 400],
    ["whose header names another tool", { id: 7 }, { "mcp-name": "x" }, 400],
  ])("%s is never recorded as a good one", async (_name, id, headers, sent) => {
    const response = await rawCall(
      {
        jsonrpc: "2.0",
        ...id,
        method: "tools/call",
        params: {
          name: "account_list",
          arguments: {},
          _meta: NEW_CLIENT_META,
        },
      },
      headers,
    );

    expect(response.status).toBe(sent);
    expect(toolRuns).toEqual([]);
    expect(await storedCalls()).toMatchObject([
      {
        operation: "account.list",
        outcome: "invalid_input",
        durationMs: null,
        count: 1,
      },
    ]);
  });
});

describe("a tool that ran and did not succeed", () => {
  it.each<[string, string, () => unknown]>([
    [
      "an error for the user without a code",
      "error",
      () => {
        throw new DomainError("Nie ma takiego pliku");
      },
    ],
    [
      "an error for the user with a known code",
      "failed",
      () => {
        throw new DomainError("x", { code: "organizations.timezone-denied" });
      },
    ],
    [
      "an error for the user whose code has no text",
      "error",
      () => {
        throw new DomainError("x", { code: "account.no-such-code" });
      },
    ],
    [
      "a missing row",
      "error",
      () =>
        prisma.user.findUniqueOrThrow({
          where: { id: "0190a000-0000-4000-8000-0000000000ff" },
          select: { id: true },
        }),
    ],
    [
      "a query without an organization",
      "error",
      () => prisma.mcpGrantActivity.findMany({ select: { clientId: true } }),
    ],
    ["a result of the wrong type", "error", () => ({ items: 5 })],
    [
      "a result that cannot be cut",
      "error",
      () => ({ items: [], total: 1, text: "x".repeat(50_001) }),
    ],
    [
      "a module closed to the caller",
      "denied",
      () => requireModuleAccess("dashboard"),
    ],
    [
      "no organization",
      "denied",
      () => {
        throw new NoOrganizationError();
      },
    ],
  ])(
    "because of %s is recorded as %s, once for each call and with its time",
    async (_name, outcome, run) => {
      report.run = run;
      await callTool(token, "account_report", {}, WITH_CID);
      await callTool(token, "account_report", {}, WITH_CID);

      const row = {
        organizationId: world.alfaId,
        credentialType: "oauth_client",
        credentialId: clientId,
        userId: world.basiaId,
        operation: "account.report",
        method: null,
        status: null,
        outcome,
        reason: null,
        durationMs: expect.any(Number),
        count: 1,
        correlationId: CID,
      };
      expect(await storedCalls()).toEqual([row, row]);
    },
  );

  it.each(GENERATIONS)(
    "is told apart from a good one for a client of %s",
    async (generation) => {
      failWith(new Error("internal-detail"));

      await callTool(token, "account_report", {}, { generation });

      expect(await storedCalls()).toMatchObject([{ outcome: "error" }]);
    },
  );
});

describe("a call whose tools cannot be prepared", () => {
  it("is an error of the app in the row, not of the caller", async () => {
    failingDatabase.model = "Organization";

    const { error } = await callTool(token, "account_list", {}, WITH_CID);
    failingDatabase.model = null;

    expect(error).toEqual({ code: -32603, message: "Internal server error" });
    expect(await storedCalls()).toMatchObject([
      {
        organizationId: world.alfaId,
        operation: "account.list",
        outcome: "error",
        count: 1,
        correlationId: CID,
      },
    ]);
  });
});

describe("a call whose connection cannot be checked", () => {
  it.each(["Member", "OauthConsent"])(
    "because %s cannot be read is an error of the app in one row",
    async (model) => {
      failingDatabase.model = model;

      const response = await sendRpc(
        "2026-07-28",
        "tools/call",
        { name: "account_list" },
        { token, ...WITH_CID },
      );
      failingDatabase.model = null;

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "internal" });
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-correlation-id")).toBe(CID);
      expect(toolRuns).toEqual([]);
      expect(await storedCalls()).toEqual([
        {
          organizationId: world.alfaId,
          credentialType: "oauth_client",
          credentialId: clientId,
          userId: world.basiaId,
          operation: "account.list",
          method: null,
          status: null,
          outcome: "error",
          reason: null,
          durationMs: null,
          count: 1,
          correlationId: CID,
        },
      ]);
    },
  );

  it("has the new id of the answer in its row when the caller sent none", async () => {
    failingDatabase.model = "OauthConsent";

    const response = await sendRpc(
      "2025-06-18",
      "tools/call",
      { name: "tajna-nazwa" },
      { token },
    );
    failingDatabase.model = null;
    const rows = await storedCalls();

    expect(response.status).toBe(500);
    expect(rows).toMatchObject([{ operation: "unknown", outcome: "error" }]);
    expect(rows[0]?.correlationId).toBe(
      response.headers.get("x-correlation-id"),
    );
  });

  it("is an error of the app in one row when the call breaks before any tool", async () => {
    const request = requestTo("POST", {
      token,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "account_list" },
      }),
      ...WITH_CID,
    });

    const response = await answerCall(request, moduleMcpTools, () =>
      Promise.reject(new Error("internal-detail")),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal" });
    expect(await storedCalls()).toMatchObject([
      {
        operation: "account.list",
        outcome: "error",
        durationMs: null,
        count: 1,
        correlationId: CID,
      },
    ]);
  });

  it("leaves no row when it only asks for the tools", async () => {
    failingDatabase.model = "OauthConsent";

    const response = await sendRpc("2026-07-28", "tools/list", {}, { token });
    failingDatabase.model = null;

    expect(response.status).toBe(500);
    expect(await storedCalls()).toEqual([]);
  });
});

describe("what a caller sent and what it got", () => {
  it("are in no row and no log line of a good, a refused and a failed call", async () => {
    const sent = {
      limit: 77,
      note: "tajna-wartosc",
      filter: { from: "2031-07-19" },
    };
    report.run = () => ({ items: ["tajny-wynik"], total: 424_242 });
    await callTool(token, "account_report", sent);
    await callTool(token, "account_report", { ...sent, limit: "77" });
    await callTool(token, "dashboard_list", { "tajne-pole": 77 });
    await callTool(token, "tajna-nazwa", { "tajne-pole": 77 });
    failWith(new Error("internal-detail"));
    await callTool(token, "account_report", sent);

    const rows = await storedCalls();

    expect(rows.map(({ outcome }) => outcome)).toEqual([
      "ok",
      "invalid_input",
      "denied",
      "denied",
      "error",
    ]);
    const kept = `${JSON.stringify(rows.map((row) => ({ ...row, durationMs: null })))}\n${everythingLogged()}`;
    for (const text of [
      /tajn/,
      /\blimit\b/,
      /\bnote\b/,
      /\bfilter\b/,
      /\b77\b/,
      /2031-07-19/,
      /424_?242/,
      /@example\.com/,
    ]) {
      expect(kept).not.toMatch(text);
    }
    expect(kept).not.toContain(token.slice(-20));
  });
});

describe("the user and the organization of a row", () => {
  it("are those of the token, whatever the arguments and the cookies say", async () => {
    const cookies = await (await signedIn(ANNA)).requestHeaders();
    await storedCalls();
    await callTool(
      token,
      "account_list",
      { organizationId: world.betaId, userId: world.annaId },
      { headers: { cookie: cookies.get("cookie") ?? "" } },
    );

    expect(await storedCalls()).toMatchObject([
      { organizationId: world.alfaId, userId: world.basiaId },
    ]);
  });

  it("follow the organization of each token of one user", async () => {
    const inBeta = { ...anna, organizationId: world.betaId };
    await storeConsent(inBeta);
    await callTool(await tokenFor(anna), "dashboard_list");
    await callTool(await tokenFor(inBeta), "dashboard_list");

    expect(await storedCalls()).toMatchObject([
      { organizationId: world.alfaId, userId: world.annaId, outcome: "ok" },
      { organizationId: world.betaId, userId: world.annaId, outcome: "denied" },
    ]);
    expect(scopesOf("ApiCallLog.createMany").sort()).toEqual(
      [world.alfaId, world.betaId].sort(),
    );
  });

  it("stay with their own calls when several run at once", async () => {
    report.run = async () => {
      await prisma.user.count();
      return { items: [], total: 0 };
    };
    const ofAnna = await tokenFor(anna);

    await Promise.all([
      callTool(token, "dashboard_list", {}, WITH_CID),
      callTool(
        ofAnna,
        "account_report",
        {},
        { headers: { "x-correlation-id": CID_2 } },
      ),
      callTool(
        ofAnna,
        "account_list",
        { limit: 0 },
        { headers: { "x-correlation-id": CID_3 } },
      ),
    ]);

    const rows = await storedCalls();
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userId: world.basiaId,
          operation: "dashboard.list",
          outcome: "denied",
          correlationId: CID,
        }),
        expect.objectContaining({
          userId: world.annaId,
          operation: "account.report",
          outcome: "ok",
          correlationId: CID_2,
        }),
        expect.objectContaining({
          userId: world.annaId,
          operation: "account.list",
          outcome: "invalid_input",
          correlationId: CID_3,
        }),
      ]),
    );
  });
});

describe("equal refused calls in a minute", () => {
  it("are one row and one sum for each user of the app", async () => {
    const ofAnna = await tokenFor(anna);
    for (const sent of [ofAnna, token, ofAnna, token, ofAnna]) {
      await callTool(sent, "nope");
    }

    const rows = await storedCalls();

    expect(rows).toHaveLength(4);
    expect(
      rows
        .filter(({ userId }) => userId === world.annaId)
        .map(({ count }) => count),
    ).toEqual([1, 2]);
    expect(
      rows
        .filter(({ userId }) => userId === world.basiaId)
        .map(({ count }) => count),
    ).toEqual([1, 1]);
  });

  it("are apart for each app, organization, tool and outcome", async () => {
    const otherApp = { ...anna, clientId: await registeredClientId() };
    const inBeta = { ...anna, organizationId: world.betaId };
    await storeConsent(otherApp);
    await storeConsent(inBeta);
    const calls: [string, string, unknown][] = [
      [await tokenFor(anna), "nope", {}],
      [await tokenFor(otherApp), "nope", {}],
      [await tokenFor(inBeta), "nope", {}],
      [await tokenFor(anna), "account_list", { limit: 0 }],
      [await tokenFor(anna), "account_report", { limit: 0 }],
      [await tokenFor(inBeta), "dashboard_list", {}],
    ];
    for (const [sent, name, args] of [...calls, ...calls, ...calls]) {
      await callTool(sent, name, args);
    }

    const rows = await storedCalls();

    expect(rows.map(({ count }) => count)).toEqual([
      1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2,
    ]);
  });

  it("have the id of the last call and no duration in their sum", async () => {
    for (const id of [CID, CID_2, CID_3]) {
      await callTool(
        token,
        "account_list",
        { limit: 0 },
        { headers: { "x-correlation-id": id } },
      );
    }

    expect(await storedCalls()).toMatchObject([
      { count: 1, correlationId: CID, durationMs: null },
      { count: 2, correlationId: CID_3, durationMs: null },
    ]);
  });
});

describe("a request that calls no tool", () => {
  it.each([
    ["tools/list", "2026-07-28"],
    ["tools/list", "2025-06-18"],
    ["server/discover", "2026-07-28"],
    ["initialize", "2025-06-18"],
    ["ping", "2025-06-18"],
    ["subscriptions/listen", "2026-07-28"],
    ["no-such/method", "2025-06-18"],
  ] as const)(
    "%s of a client of %s leaves no row",
    async (method, generation) => {
      await askMcp(
        method,
        {
          name: "account_list",
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test", version: "1.0.0" },
        },
        { token },
        generation,
      );

      expect(await storedCalls()).toEqual([]);
    },
  );

  it.each([
    ["is not JSON", "{", 400],
    [
      "is a list",
      '[{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"account_list"}}]',
      400,
    ],
    ["is over 1 MiB", " ".repeat(1_048_577), 413],
  ])("because its body %s leaves no row", async (_name, body, status) => {
    expect((await callMcp({ token, body })).status).toBe(status);
    expect(await storedCalls()).toEqual([]);
  });
});

describe("a caller that is not let in", () => {
  const TOOL_CALL = {
    name: "tajna-nazwa",
    arguments: { "tajne-pole": "tajna-wartosc" },
  };

  async function expectOnlyOneLine(
    sent: string | undefined,
    status: number,
  ): Promise<void> {
    logs.records.length = 0;
    const response = await sendRpc("2026-07-28", "tools/call", TOOL_CALL, {
      token: sent,
      ...WITH_CID,
    });

    expect(response.status).toBe(status);
    expect(linesOfTheEndpoint()).toHaveLength(1);
    const written = everythingLogged();
    expect(written).not.toContain("tajn");
    expect(written).not.toContain("@example.com");
    if (sent !== undefined) {
      expect(written).not.toContain(sent.slice(-20));
    }
    expect(await storedCalls()).toEqual([]);
    expect(toolRuns).toEqual([]);
  }

  it("without a valid token leaves one log line and no row", async () => {
    await expectOnlyOneLine(undefined, 401);
    await expectOnlyOneLine("wrong-token-of-nobody-at-all", 401);
    await expectOnlyOneLine(await tokenFor(basia, { exp: 1_700_000_000 }), 401);
    await expectOnlyOneLine(
      await tokenFor(basia, { scope: "offline_access" }),
      403,
    );
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "is suspended",
      () =>
        prisma.user.update({
          where: { id: world.basiaId },
          data: { banned: true, banExpires: null },
        }),
    ],
    ["left the organization", () => removeMember(world.alfaId, world.basiaId)],
    [
      "disconnected the app",
      () => prisma.oauthConsent.deleteMany({ where: { clientId } }),
    ],
  ])(
    "because the user %s leaves one log line with the id and no row",
    async (_name, change) => {
      await change();

      await expectOnlyOneLine(token, 403);

      expect(everythingLogged()).toContain(CID);
    },
  );

  it("because the token names no organization leaves one log line with the id and no row", async () => {
    await expectOnlyOneLine(await tokenFor(basia, { org_id: undefined }), 403);

    expect(everythingLogged()).toContain(CID);
  });
});

describe("the call log behind an answer", () => {
  it("is not written before the answer is ready", async () => {
    const good = await callTool(token, "account_list");
    const writesBeforeTheAnswer = scopesOf("ApiCallLog.createMany");
    const refused = await callTool(token, "nope");
    const writesBeforeTheRefusal = scopesOf("ApiCallLog.createMany");

    expect(good.result).toMatchObject({
      structuredContent: { items: [{ name: "anna" }, { name: "basia" }] },
    });
    expect(refused.error).toEqual({
      code: -32602,
      message: "Tool nope not found",
    });
    expect([...writesBeforeTheAnswer, ...writesBeforeTheRefusal]).toEqual([]);
    expect(await storedCalls()).toHaveLength(2);
  });

  it.each([
    ["a good call", "account_list"],
    ["a refused call", "nope"],
  ])("is waited for once after %s", async (_name, name) => {
    await callTool(token, name);
    expect(afterTasks).toHaveLength(1);
    expect(scopesOf("ApiCallLog.createMany")).toEqual([]);

    await afterTasks[0]?.();

    expect(scopesOf("ApiCallLog.createMany")).toEqual([world.alfaId]);
    await expect(
      prisma.apiCallLog.count({ where: { organizationId: world.alfaId } }),
    ).resolves.toBe(1);
  });

  it("changes nothing in the answer when its table cannot be written", async () => {
    failingDatabase.model = "ApiCallLog";

    const response = await sendRpc(
      "2026-07-28",
      "tools/call",
      { name: "account_list", arguments: { limit: 77 } },
      { token },
    );
    await flushCallLog();
    failingDatabase.model = null;

    expect(response.status).toBe(200);
    expect((await rpcAnswerOf(response)).result).toMatchObject({
      structuredContent: { items: [{ name: "anna" }, { name: "basia" }] },
    });
    expect(logs.records.map(({ message }) => message)).toEqual([
      "[CALL LOG] Rows dropped",
    ]);
    expect(everythingLogged()).not.toMatch(/\blimit\b|\b77\b/);
  });

  it("changes nothing in the answers when it throws, and says so without what was sent", async () => {
    await flushCallLog();
    const callLog = existingCallLog();
    if (callLog === undefined) {
      throw new Error("the call log does not exist");
    }
    const add = vi.spyOn(callLog.buffer, "add").mockImplementation(() => {
      throw new Error("the call log is broken");
    });

    const good = await callTool(token, "account_list", { limit: 77 }, WITH_CID);
    const refused = await callTool(token, "tajna-nazwa", {}, WITH_CID);
    add.mockRestore();

    expect(good.result).toMatchObject({
      structuredContent: { items: [{ name: "anna" }, { name: "basia" }] },
    });
    expect(refused).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32602, message: "Tool tajna-nazwa not found" },
    });
    const written = everythingLogged();
    expect(written).toContain(CID);
    expect(written).not.toMatch(/tajn|\blimit\b|\b77\b/);
  });
});

describe("a caller that goes away while the tool runs", () => {
  it.each(GENERATIONS)(
    "still leaves its row for a client of %s",
    async (generation) => {
      const started = Promise.withResolvers<void>();
      const finish = Promise.withResolvers<void>();
      report.run = async () => {
        started.resolve();
        await finish.promise;
        return { items: [], total: 0 };
      };
      const connection = new AbortController();
      const isNew = generation === "2026-07-28";
      const original = requestTo("POST", {
        token,
        headers: {
          "mcp-name": "account_report",
          "mcp-protocol-version": generation,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: {
            name: "account_report",
            arguments: {},
            ...(isNew ? { _meta: NEW_CLIENT_META } : {}),
          },
        }),
      });
      const route = await loadRoute();

      const answer = route.POST(
        new Request(original, { signal: connection.signal }),
      );
      await started.promise;
      connection.abort();
      finish.resolve();
      await (await answer).body?.cancel();

      expect(await storedCalls()).toMatchObject([
        {
          organizationId: world.alfaId,
          userId: world.basiaId,
          operation: "account.report",
          outcome: "ok",
          count: 1,
        },
      ]);
    },
  );
});

describe("the correlation id in an answer", () => {
  const SERVER = {
    "io.modelcontextprotocol/serverInfo": {
      name: "gato-project",
      version: "1.0.0",
    },
  };

  it("is all that a new client gets besides the answer of the SDK", async () => {
    const good = await callTool(token, "account_report", {}, WITH_CID);
    const refused = await callTool(
      token,
      "account_list",
      { limit: 101 },
      WITH_CID,
    );

    expect(good).toEqual({
      jsonrpc: "2.0",
      id: 7,
      result: {
        content: [{ type: "text", text: '{"items":[],"total":0}' }],
        structuredContent: { items: [], total: 0 },
        resultType: "complete",
        _meta: { ...SERVER, correlationId: CID },
      },
    });
    expect(refused).toEqual({
      jsonrpc: "2.0",
      id: 7,
      result: {
        content: [
          {
            type: "text",
            text: "Invalid input: limit: Too big: expected number to be <=100",
          },
        ],
        isError: true,
        resultType: "complete",
        _meta: { ...SERVER, correlationId: CID },
      },
    });
  });

  it("is all that an old client gets besides the answer of the SDK", async () => {
    const options = { generation: "2025-06-18", ...WITH_CID } as const;
    const good = await callTool(token, "account_report", {}, options);
    failWith(
      new DomainError("internal-detail", {
        code: "organizations.timezone-denied",
      }),
    );
    const failed = await callTool(token, "account_report", {}, options);
    failWith(new Error("internal-detail"));
    const broken = await callTool(token, "account_report", {}, options);

    expect([good.result, failed.result, broken.result]).toEqual([
      {
        content: [{ type: "text", text: '{"items":[],"total":0}' }],
        structuredContent: { items: [], total: 0 },
        _meta: { correlationId: CID },
      },
      {
        content: [
          {
            type: "text",
            text: "Brak uprawnień do zmiany ustawień organizacji",
          },
        ],
        isError: true,
        _meta: { correlationId: CID },
      },
      {
        content: [
          {
            type: "text",
            text: "The operation failed. Reference: 0190a000-0000-7000-8000-000000000001",
          },
        ],
        isError: true,
        _meta: { correlationId: CID },
      },
    ]);
  });

  it.each(GENERATIONS)(
    "is only in the header for a client of %s when the protocol answers with an error",
    async (generation) => {
      const response = await sendRpc(
        generation,
        "tools/call",
        { name: "nope" },
        { token, ...WITH_CID },
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("x-correlation-id")).toBe(CID);
      expect(await rpcAnswerOf(response)).toEqual({
        jsonrpc: "2.0",
        id: 7,
        error: { code: -32602, message: "Tool nope not found" },
      });
    },
  );

  it("is not taken from the message of the caller", async () => {
    const { result } = await askMcp(
      "tools/call",
      { name: "account_list", _meta: { correlationId: "tajna-wartosc" } },
      { token, ...WITH_CID },
      "2025-06-18",
    );

    expect(result?._meta).toEqual({ correlationId: CID });
    expect(JSON.stringify(await storedCalls())).not.toContain("tajna-wartosc");
  });
});
