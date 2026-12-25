import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { database } = vi.hoisted(() => ({
  database: { writes: 0, failure: null as Error | null },
}));

vi.mock("@/shared/lib/prisma", () => {
  const ROW = { id: "row-1", count: 1 };
  const answers = (operation: string): unknown =>
    operation === "findMany" ? [ROW] : ROW;
  const isWrite = (operation: string) =>
    /^(create|update|upsert|\$executeRaw)/.test(operation);
  const run = async (operation: string): Promise<unknown> => {
    if (isWrite(operation)) {
      database.writes += 1;
      if (database.failure !== null) {
        throw database.failure;
      }
    }
    return answers(operation);
  };
  const model = new Proxy(
    {},
    { get: (_target, operation) => () => run(String(operation)) },
  );
  const prisma: unknown = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key === "$transaction") {
          return (work: unknown) =>
            typeof work === "function"
              ? work(prisma)
              : Promise.all(work as Promise<unknown>[]);
        }
        return String(key).startsWith("$") ? () => run(String(key)) : model;
      },
    },
  );
  return { prisma, authPrisma: prisma };
});

import { captureLogs, type LogCapture } from "@/test/logs";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const MILLISECOND_BEFORE_THE_MINUTE = new Date("2027-01-15T10:00:59.999Z");
const MINUTE_LATER = new Date("2027-01-15T10:01:00.000Z");
const SECONDS_LATER_61 = new Date("2027-01-15T10:01:01.000Z");
const SECONDS_LATER_100 = new Date("2027-01-15T10:01:40.000Z");

const GRANT = {
  userId: "0190a000-0000-7000-8000-0000000000a1",
  clientId: "client-1",
  organizationId: "0190a000-0000-7000-8000-0000000000b1",
};

let logs: LogCapture;

async function hasWritten(grant: typeof GRANT): Promise<boolean> {
  const { recordGrantUse } =
    await import("@/features/mcp/services/grant-activity");
  const connection = { ...grant, scopes: ["mcp:read"] };
  const before = database.writes;
  await recordGrantUse(connection as Parameters<typeof recordGrantUse>[0]);
  await new Promise((resolve) => setImmediate(resolve));
  return database.writes > before;
}

beforeEach(() => {
  vi.resetModules();
  database.writes = 0;
  database.failure = null;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
  vi.useRealTimers();
});

describe("writing the last use of a grant", () => {
  it("happens at most once in 60 seconds, counted from the last write", async () => {
    expect(await hasWritten(GRANT)).toBe(true);
    vi.setSystemTime(MILLISECOND_BEFORE_THE_MINUTE);
    expect(await hasWritten(GRANT)).toBe(false);
    vi.setSystemTime(SECONDS_LATER_61);
    expect(await hasWritten(GRANT)).toBe(true);
    vi.setSystemTime(SECONDS_LATER_100);
    expect(await hasWritten(GRANT)).toBe(false);
  });

  it.each([
    ["user", { ...GRANT, userId: "0190a000-0000-7000-8000-0000000000a2" }],
    ["app", { ...GRANT, clientId: "client-2" }],
    [
      "organization",
      { ...GRANT, organizationId: "0190a000-0000-7000-8000-0000000000b2" },
    ],
  ])("is not held back by the same use of another %s", async (_key, other) => {
    expect(await hasWritten(GRANT)).toBe(true);
    expect(await hasWritten(other)).toBe(true);
    expect(await hasWritten(GRANT)).toBe(false);
  });

  it("happens again after exactly 60 seconds", async () => {
    expect(await hasWritten(GRANT)).toBe(true);
    vi.setSystemTime(MINUTE_LATER);
    expect(await hasWritten(GRANT)).toBe(true);
  });

  it("remembers the last 10,000 grants and forgets the one written longest ago", async () => {
    const { recordGrantUse } =
      await import("@/features/mcp/services/grant-activity");
    const use = (clientId: string) => recordGrantUse({ ...GRANT, clientId });
    const wasWritten = (clientId: string) => hasWritten({ ...GRANT, clientId });
    await use("first");
    await use("second");
    for (let index = 3; index <= 10_000; index += 1) {
      await use(`client-${index}`);
    }
    vi.setSystemTime(MILLISECOND_BEFORE_THE_MINUTE);
    expect(await wasWritten("first")).toBe(false);
    vi.setSystemTime(MINUTE_LATER);
    expect(await wasWritten("first")).toBe(true);
    vi.setSystemTime(NOW);

    expect(await wasWritten("one more")).toBe(true);

    expect(await wasWritten("client-3")).toBe(false);
    expect(await wasWritten("client-10000")).toBe(false);
    expect(await wasWritten("first")).toBe(false);
    expect(await wasWritten("second")).toBe(true);
  });

  it("happens once for calls that arrive together", async () => {
    await hasWritten(GRANT);
    const writesOfOneCall = database.writes;

    await Promise.all([
      hasWritten({ ...GRANT, clientId: "client-2" }),
      hasWritten({ ...GRANT, clientId: "client-2" }),
      hasWritten({ ...GRANT, clientId: "client-2" }),
    ]);

    expect(database.writes - writesOfOneCall).toBe(writesOfOneCall);
  });

  it("logs a failed write and does not throw", async () => {
    database.failure = new Error("connection refused");

    await expect(hasWritten(GRANT)).resolves.toBe(true);

    expect(logs.records).toMatchObject([
      {
        level: "error",
        message: "[MCP] The last use of an app could not be stored",
        attributes: {
          organizationId: "0190a000-0000-7000-8000-0000000000b1",
        },
      },
    ]);
  });
});
