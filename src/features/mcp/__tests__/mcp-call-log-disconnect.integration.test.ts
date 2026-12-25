import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (await import("./after-tasks-fixture")).after,
}));
vi.mock("@/gato.config", async () => {
  const { modulesOfTheTestTools } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: modulesOfTheTestTools(),
    },
  };
});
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

import { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { callerWhoLeaves, forgetAfterTasks } from "./after-tasks-fixture";
import type { World } from "./consent-world-fixture";
import { holdNextQueryOf } from "./failing-database-fixture";
import { storedCalls } from "./mcp-call-log-fixture";
import { GENERATIONS, sendRpc, type Generation } from "./mcp-client-fixture";
import { seedWorldOfTheEndpoint } from "./mcp-route-fixture";
import { tokenFor } from "./mcp-token-fixture";
import { report, resetTools, toolRuns } from "./mcp-tools-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const CID = "0190a000-0000-7000-8000-000000000001";
const PRINCIPAL_LOOKUP = "OauthConsent";
const TOOL_LIST = "Organization";

let world: World;
let clientId: string;
let token: string;

async function callAndLeaveDuring(
  heldModel: string,
  generation: Generation,
  args: unknown = {},
) {
  const caller = callerWhoLeaves();
  const query = holdNextQueryOf(heldModel);
  const answer = sendRpc(
    generation,
    "tools/call",
    { name: "account_report", arguments: args },
    { token, signal: caller.signal, headers: { "x-correlation-id": CID } },
  );
  await query.reached;
  caller.leave();
  await new Promise((resolve) => setImmediate(resolve));
  query.release();
  return { response: await answer, caller };
}

function storedRow(outcome: string, durationMs: unknown) {
  return {
    organizationId: world.alfaId,
    credentialType: "oauth_client",
    credentialId: clientId,
    userId: world.basiaId,
    operation: "account.report",
    method: null,
    status: null,
    outcome,
    reason: null,
    durationMs,
    count: 1,
    correlationId: CID,
  };
}

beforeEach(async () => {
  resetTools();
  world = await seedWorldOfTheEndpoint();
  clientId = await registeredClientId();
  const basia = {
    userId: world.basiaId,
    clientId,
    organizationId: world.alfaId,
  };
  await storeConsent(basia);
  token = await tokenFor(basia);
  forgetAfterTasks();
  seenQueries.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a caller of 2025-06-18 that leaves while its tools are prepared", () => {
  it("leaves one good row with the time of the tool", async () => {
    const { caller } = await callAndLeaveDuring(TOOL_LIST, "2025-06-18");
    await caller.tasksDone;

    expect(await storedCalls()).toEqual([storedRow("ok", expect.any(Number))]);
    expect(toolRuns).toEqual([{ tool: "account.report", input: {} }]);
  });

  it("leaves a row for each of four calls", { timeout: 60_000 }, async () => {
    for (let call = 0; call < 4; call += 1) {
      const { caller } = await callAndLeaveDuring(TOOL_LIST, "2025-06-18");
      await caller.tasksDone;
    }

    const good = storedRow("ok", expect.any(Number));
    expect(await storedCalls()).toEqual([good, good, good, good]);
    expect(toolRuns).toHaveLength(4);
  });

  it.each<[string, string, Error]>([
    [
      "an error for the user",
      "failed",
      new DomainError("x", { code: "organizations.timezone-denied" }),
    ],
    [
      "an error for the user without a code",
      "error",
      new DomainError("internal-detail"),
    ],
    ["an unexpected error", "error", new Error("internal-detail")],
  ])(
    "leaves the outcome of a tool that ends with %s",
    async (_name, outcome, error) => {
      report.run = () => {
        throw error;
      };

      const { caller } = await callAndLeaveDuring(TOOL_LIST, "2025-06-18");
      await caller.tasksDone;

      expect(await storedCalls()).toEqual([
        storedRow(outcome, expect.any(Number)),
      ]);
    },
  );

  it("leaves its row for a refusal of the SDK that nobody reads", async () => {
    const { caller } = await callAndLeaveDuring(
      TOOL_LIST,
      "2025-06-18",
      "not-an-object",
    );
    await caller.tasksDone;

    expect(scopesOf("ApiCallLog.createMany")).toEqual([world.alfaId]);
    expect(await storedCalls()).toEqual([storedRow("invalid_input", null)]);
    expect(toolRuns).toEqual([]);
  });

  it("keeps the task after the answer open until the row is written", async () => {
    const finish = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    report.run = async () => {
      started.resolve();
      await finish.promise;
      return { items: [], total: 0 };
    };

    const { caller } = await callAndLeaveDuring(TOOL_LIST, "2025-06-18");
    await started.promise;
    expect(caller.progress.tasksEnded).toBe(false);
    expect(scopesOf("ApiCallLog.createMany")).toEqual([]);
    finish.resolve();
    await caller.tasksDone;

    expect(scopesOf("ApiCallLog.createMany")).toEqual([world.alfaId]);
    expect(await storedCalls()).toMatchObject([{ outcome: "ok", count: 1 }]);
  });
});

describe("a caller that leaves while its connection is checked", () => {
  it("leaves one good row when the tool of a client of 2025-06-18 still runs", async () => {
    const { response } = await callAndLeaveDuring(
      PRINCIPAL_LOOKUP,
      "2025-06-18",
    );
    await response.text();

    expect(await storedCalls()).toEqual([storedRow("ok", expect.any(Number))]);
  });
});

describe("a caller of 2026-07-28 that leaves before any tool runs", () => {
  it.each([
    ["its connection is checked", PRINCIPAL_LOOKUP],
    ["its tools are prepared", TOOL_LIST],
  ])(
    "while %s leaves one failed row without a duration",
    async (_name, heldModel) => {
      const { response } = await callAndLeaveDuring(heldModel, "2026-07-28");

      expect(response.status).toBe(499);
      expect(toolRuns).toEqual([]);
      expect(await storedCalls()).toEqual([storedRow("failed", null)]);
    },
  );

  it("has its row written when the task after the answer ends", async () => {
    const { caller } = await callAndLeaveDuring(TOOL_LIST, "2026-07-28");
    await caller.tasksDone;

    expect(scopesOf("ApiCallLog.createMany")).toEqual([world.alfaId]);
    expect(await storedCalls()).toMatchObject([
      { outcome: "failed", durationMs: null, count: 1 },
    ]);
  });
});

describe("a caller that leaves while its tool runs", () => {
  it.each(
    GENERATIONS.flatMap((generation) => [
      { generation, end: "a result", outcome: "ok" },
      { generation, end: "an unexpected error", outcome: "error" },
      { generation, end: "an error for the user", outcome: "failed" },
    ]),
  )(
    "with a client of $generation leaves the time and outcome of a tool that ends with $end",
    async ({ generation, outcome }) => {
      const started = Promise.withResolvers<void>();
      const left = Promise.withResolvers<void>();
      report.run = async () => {
        started.resolve();
        await left.promise;
        await new Promise((resolve) => setTimeout(resolve, 60));
        if (outcome === "error") {
          throw new Error("internal-detail");
        }
        if (outcome === "failed") {
          throw new DomainError("x", {
            code: "organizations.timezone-denied",
          });
        }
        return { items: [], total: 0 };
      };
      const caller = callerWhoLeaves();

      const answer = sendRpc(
        generation,
        "tools/call",
        { name: "account_report", arguments: {} },
        { token, signal: caller.signal, headers: { "x-correlation-id": CID } },
      );
      await started.promise;
      caller.leave();
      await new Promise((resolve) => setImmediate(resolve));
      expect(caller.progress.tasksEnded).toBe(false);
      left.resolve();
      await answer;
      await caller.tasksDone;

      const rows = await storedCalls();
      expect(rows).toEqual([storedRow(outcome, expect.any(Number))]);
      expect(rows[0]?.durationMs).toBeGreaterThanOrEqual(50);
      expect(rows[0]?.durationMs).toBeLessThan(2000);
    },
  );
});
