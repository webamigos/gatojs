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

vi.hoisted(() => {
  process.env.MCP_RATE_LIMIT_PER_MINUTE = "2";
});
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

import { flushCallLog } from "@/shared/lib/call-log";
import { existingCallLog } from "@/shared/lib/call-log/shared-call-log";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { callerWhoLeaves, forgetAfterTasks } from "./after-tasks-fixture";
import type { World } from "./consent-world-fixture";
import { storedCalls } from "./mcp-call-log-fixture";
import { GENERATIONS, sendRpc } from "./mcp-client-fixture";
import { callMcp, seedWorldOfTheEndpoint } from "./mcp-route-fixture";
import { tokenFor, type Holder } from "./mcp-token-fixture";
import { resetTools, toolRuns } from "./mcp-tools-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const CID = "0190a000-0000-7000-8000-000000000001";

let world: World;
let basia: Holder;
let token: string;
let logs: LogCapture;

async function connected(holder: Holder): Promise<string> {
  await storeConsent(holder);
  return tokenFor(holder);
}

async function spendTheLimit(sent: string): Promise<void> {
  for (let call = 0; call < 2; call += 1) {
    const { status } = await sendRpc(
      "2026-07-28",
      "tools/list",
      {},
      { token: sent },
    );
    expect(status).toBe(200);
  }
}

const encoder = new TextEncoder();
const CALL_START =
  '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"account_list","arguments":{"note":"';
const CALL_END = '"}}}';

function callOfBytes(size: number): string {
  const note = "x".repeat(size - CALL_START.length - CALL_END.length);
  return `${CALL_START}${note}${CALL_END}`;
}

interface EndlessBody {
  body: ReadableStream<Uint8Array>;
  stop(): void;
}

function silentBody(): EndlessBody {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(callOfBytes(200)));
    },
  });
  return { body, stop: () => undefined };
}

function drippingBody(): EndlessBody {
  let timer: NodeJS.Timeout | undefined;
  const stop = () => clearInterval(timer);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(callOfBytes(200)));
      timer = setInterval(() => controller.enqueue(encoder.encode(" ")), 100);
    },
    cancel: stop,
  });
  return { body, stop };
}

function answerWithinThreeSeconds(
  answer: Promise<Response>,
): Promise<Response | "no answer within 3 seconds"> {
  return Promise.race([
    answer,
    new Promise<"no answer within 3 seconds">((resolve) => {
      setTimeout(() => resolve("no answer within 3 seconds"), 3000);
    }),
  ]);
}

async function expectLimited(response: Response): Promise<void> {
  expect(response.status).toBe(429);
  expect(response.headers.get("ratelimit-policy")).toBe('"default";q=2;w=60');
  expect(response.headers.get("ratelimit")).toBe('"default";a=0;w=60');
  expect(response.headers.get("retry-after")).toBe("60");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ error: "rate_limited" });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  resetTools();
  world = await seedWorldOfTheEndpoint();
  basia = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  token = await connected(basia);
  await spendTheLimit(token);
  forgetAfterTasks();
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a call over the limit", () => {
  it.each(GENERATIONS)(
    "of a client of %s is one row with the tool it named",
    async (generation) => {
      await expectLimited(
        await sendRpc(
          generation,
          "tools/call",
          { name: "account_list" },
          { token, headers: { "x-correlation-id": CID } },
        ),
      );

      expect(await storedCalls()).toEqual([
        {
          organizationId: world.alfaId,
          credentialType: "oauth_client",
          credentialId: basia.clientId,
          userId: world.basiaId,
          operation: "account.list",
          method: null,
          status: null,
          outcome: "rate_limited",
          reason: null,
          durationMs: null,
          count: 1,
          correlationId: CID,
        },
      ]);
      expect(toolRuns).toEqual([]);
    },
  );

  it("keeps the key of a hidden tool and no name or argument of the caller", async () => {
    for (const name of ["dashboard_list", "tajna-nazwa", "__proto__"]) {
      await expectLimited(
        await sendRpc(
          "2026-07-28",
          "tools/call",
          { name, arguments: { "tajne-pole": "tajna-wartosc" } },
          { token },
        ),
      );
    }

    const rows = await storedCalls();

    expect(
      rows.map(({ operation, outcome, count }) => ({
        operation,
        outcome,
        count,
      })),
    ).toEqual([
      { operation: "dashboard.list", outcome: "rate_limited", count: 1 },
      { operation: "unknown", outcome: "rate_limited", count: 1 },
      { operation: "unknown", outcome: "rate_limited", count: 1 },
    ]);
    expect(
      JSON.stringify(rows) +
        inspect(logs.records, { depth: 20, maxStringLength: null }),
    ).not.toContain("tajn");
  });

  it("is two rows a minute for a flood, for each user and organization", async () => {
    const anna = { ...basia, userId: world.annaId };
    const others = [
      await connected(anna),
      await connected({ ...anna, organizationId: world.betaId }),
    ];
    for (const other of others) {
      await spendTheLimit(other);
    }
    for (const sent of [token, ...others]) {
      for (let call = 0; call < 10; call += 1) {
        await sendRpc(
          "2026-07-28",
          "tools/call",
          { name: "account_list" },
          { token: sent },
        );
      }
    }

    const rows = await storedCalls();

    expect(rows).toHaveLength(6);
    for (const [userId, organizationId] of [
      [world.basiaId, world.alfaId],
      [world.annaId, world.alfaId],
      [world.annaId, world.betaId],
    ]) {
      expect(
        rows
          .filter(
            (row) =>
              row.userId === userId && row.organizationId === organizationId,
          )
          .map(({ count }) => count),
      ).toEqual([1, 9]);
    }
  });

  it.each(["tools/list", "initialize", "subscriptions/listen"])(
    "that only asks for %s leaves no row",
    async (method) => {
      await expectLimited(
        await sendRpc(
          "2025-06-18",
          method,
          { name: "account_list" },
          { token },
        ),
      );

      expect(await storedCalls()).toEqual([]);
    },
  );

  it.each([
    ["is not JSON", "{"],
    ["is a list", "[]"],
    ["is over 1 MiB", " ".repeat(1_048_577)],
  ])("whose body %s gets the same answer and no row", async (_name, body) => {
    await expectLimited(await callMcp({ token, body }));

    expect(await storedCalls()).toEqual([]);
  });

  it("leaves its row with a body of 65,536 bytes", async () => {
    const body = callOfBytes(65_536);
    expect(encoder.encode(body)).toHaveLength(65_536);

    await expectLimited(await callMcp({ token, body }));

    expect(await storedCalls()).toMatchObject([
      { operation: "account.list", outcome: "rate_limited", count: 1 },
    ]);
  });

  it.each<[string, string, Record<string, string>]>([
    ["of 65,537 bytes", callOfBytes(65_537), {}],
    [
      "that says it has 65,537 bytes",
      callOfBytes(65_537),
      { "content-length": "65537" },
    ],
    [
      "of 80,000 bytes in fewer characters",
      `${CALL_START}${"\u017c".repeat(40_000)}${CALL_END}`,
      {},
    ],
  ])(
    "gets the same answer and no row with a body %s",
    async (_name, body, headers) => {
      await expectLimited(await callMcp({ token, body, headers }));

      expect(await storedCalls()).toEqual([]);
    },
  );

  it.each<[string, () => EndlessBody]>([
    ["stops in the middle", silentBody],
    ["comes byte by byte", drippingBody],
  ])(
    "gets the same answer within 3 seconds and no row when its body %s and never ends",
    async (_name, endless) => {
      const { body, stop } = endless();

      const answer = await answerWithinThreeSeconds(callMcp({ token, body }));
      stop();

      if (answer === "no answer within 3 seconds") {
        throw new Error(answer);
      }
      await expectLimited(answer);
      expect(await storedCalls()).toEqual([]);
    },
  );

  it("gets the same answer when the call log throws", async () => {
    await flushCallLog();
    const callLog = existingCallLog();
    if (callLog === undefined) {
      throw new Error("the call log does not exist");
    }
    const add = vi.spyOn(callLog.buffer, "add").mockImplementation(() => {
      throw new Error("the call log is broken");
    });

    const response = await sendRpc(
      "2026-07-28",
      "tools/call",
      { name: "account_list" },
      { token },
    );
    add.mockRestore();

    await expectLimited(response);
  });

  it("has its row written when the task after the answer ends", async () => {
    const caller = callerWhoLeaves();
    await expectLimited(
      await sendRpc(
        "2026-07-28",
        "tools/call",
        { name: "account_list" },
        { token },
      ),
    );
    caller.leave();
    await caller.tasksDone;

    await expect(
      prisma.apiCallLog.count({ where: { organizationId: world.alfaId } }),
    ).resolves.toBe(1);
  });

  it("is followed by an ordinary row in the next minute", async () => {
    await sendRpc(
      "2026-07-28",
      "tools/call",
      { name: "account_list" },
      { token },
    );
    vi.advanceTimersByTime(60_000);
    await sendRpc(
      "2026-07-28",
      "tools/call",
      { name: "account_list" },
      { token },
    );

    expect(await storedCalls()).toMatchObject([
      { outcome: "rate_limited", count: 1 },
      { outcome: "ok", count: 1 },
    ]);
  });
});
