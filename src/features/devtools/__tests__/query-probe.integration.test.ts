import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { createCollector } from "../services/collector";
import { createSink } from "../services/sink";

type DevelopmentPrisma = typeof import("@/shared/lib/prisma").prisma;

const globalHolder = globalThis as unknown as { prisma?: unknown };

let prisma: DevelopmentPrisma;
let TenantScopeError: typeof import("@/shared/lib/tenant-scope").TenantScopeError;

beforeAll(async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.resetModules();
  delete globalHolder.prisma;
  ({ prisma } = await import("@/shared/lib/prisma"));
  ({ TenantScopeError } = await import("@/shared/lib/tenant-scope"));
});

afterEach(() => {
  removeDevtoolsSink();
});

afterAll(async () => {
  await prisma.$disconnect();
  delete globalHolder.prisma;
  vi.unstubAllEnvs();
});

function queryRecords(records: { kind: string; data: unknown }[]) {
  return records
    .filter((record) => record.kind === "query")
    .map((record) => record.data as Record<string, unknown>);
}

describe("query probe against a real database", () => {
  it("records a query entry with the table, a numeric duration and the params", async () => {
    const records: { kind: string; data: unknown }[] = [];
    installDevtoolsSink(
      { record: (kind, data) => records.push({ kind, data }) },
      () => undefined,
    );

    await prisma.organization.findMany({ where: { id: "x" } });

    await vi.waitFor(() => {
      expect(queryRecords(records).length).toBeGreaterThan(0);
    });
    const [entry] = queryRecords(records).filter(
      (data) =>
        typeof data.sql === "string" && data.sql.includes("organizations"),
    );
    expect(entry.sql).toContain("organizations");
    expect(typeof entry.durationMs).toBe("number");
    expect(Array.isArray(entry.params)).toBe(true);
    expect(entry.params).toContain("x");
  });

  it("drops the params in the stored entry without the opt-in", async () => {
    const collector = createCollector({
      now: () => new Date(1_700_000_000_000),
      random: () => "a".repeat(32),
    });
    const session = collector.openSession();
    const sink = createSink(collector, {
      secretValues: () => new Map(),
      attribute: async () => ({ session, page: null, requestId: null }),
      sqlParams: () => false,
      onUnknownKind: () => undefined,
    });
    installDevtoolsSink(sink, () => undefined);

    await prisma.organization.findMany({ where: { id: "x" } });

    await vi.waitFor(async () => {
      await collector.settled();
      const { entries } = collector.entriesFor(session, {
        since: 0,
        limit: 100,
        loopback: true,
      });
      expect(entries.some((entry) => entry.kind === "query")).toBe(true);
    });
    const stored = collector
      .entriesFor(session, { since: 0, limit: 100, loopback: true })
      .entries.filter((entry) => entry.kind === "query");
    for (const entry of stored) {
      expect(entry.data).not.toHaveProperty("params");
      expect(entry.data).toHaveProperty("sql");
    }
    expect(JSON.stringify(stored)).not.toContain('"x"');
  });

  it("returns the same rows with no sink and with a throwing sink", async () => {
    const without = await prisma.organization.findMany({ where: { id: "x" } });
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink failed");
        },
      },
      () => undefined,
    );

    const withThrowing = await prisma.organization.findMany({
      where: { id: "x" },
    });

    expect(without).toEqual([]);
    expect(withThrowing).toEqual([]);
  });

  it("still throws TenantScopeError for a query without an organization filter", async () => {
    installDevtoolsSink({ record: () => undefined }, () => undefined);

    await expect(
      prisma.organizationModuleSetup.findMany({}),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });
});
