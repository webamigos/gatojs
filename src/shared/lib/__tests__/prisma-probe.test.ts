// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";

const mocks = vi.hoisted(() => {
  const baseClient = { $on: vi.fn(), $extends: vi.fn() };
  const archivedClient = { $extends: vi.fn() };
  const tenantScopedClient = { $extends: vi.fn() };
  const authScopedClient = { $extends: vi.fn() };
  return {
    baseClient,
    archivedClient,
    tenantScopedClient,
    authScopedClient,
    PrismaClient: vi.fn(),
    PrismaPg: vi.fn(),
  };
});

vi.mock("@/generated/prisma/client", () => ({
  Prisma: {
    ModelName: { Item: "Item" },
    ItemScalarFieldEnum: { id: "id" },
  },
  PrismaClient: mocks.PrismaClient,
}));
vi.mock("@prisma/adapter-pg", () => ({ PrismaPg: mocks.PrismaPg }));
vi.mock("@/shared/lib/archive/archive-extension", () => ({
  archiveExtension: { name: "archive-sentinel" },
}));
vi.mock("@/shared/lib/tenant-scope/tenant-scope-extension", () => ({
  tenantScopeExtension: { name: "tenant-scope-sentinel" },
  authTenantScopeExtension: { name: "auth-tenant-scope-sentinel" },
}));
vi.mock("@/shared/lib/auth/user-profile-prisma-extension", () => ({
  userProfileExtension: { name: "user-profile-sentinel" },
}));

const globalHolder = globalThis as unknown as {
  prisma?: unknown;
  authPrisma?: unknown;
};

type QueryHandler = (event: {
  query: string;
  duration: number;
  target: string;
  params: string;
}) => void;

async function loadPrisma(nodeEnv: string) {
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.resetModules();
  delete globalHolder.prisma;
  return import("../prisma");
}

function registeredQueryHandler(): QueryHandler {
  const call = mocks.baseClient.$on.mock.calls.find(
    ([eventName]) => eventName === "query",
  );
  expect(call).toBeDefined();
  return call![1] as QueryHandler;
}

beforeEach(() => {
  mocks.baseClient.$on.mockReset();
  mocks.tenantScopedClient.$extends
    .mockReset()
    .mockImplementation(() => ({ extended: true }));
  mocks.authScopedClient.$extends
    .mockReset()
    .mockImplementation(() => ({ extendedForAuth: true }));
  mocks.archivedClient.$extends
    .mockReset()
    .mockImplementation(() => mocks.tenantScopedClient);
  mocks.baseClient.$extends
    .mockReset()
    .mockImplementation(({ name }: { name: string }) =>
      new Map<string, unknown>([
        ["archive-sentinel", mocks.archivedClient],
        ["auth-tenant-scope-sentinel", mocks.authScopedClient],
        ["tenant-scope-sentinel", mocks.tenantScopedClient],
      ]).get(name),
    );
  mocks.PrismaClient.mockReset().mockImplementation(function () {
    return mocks.baseClient;
  });
  mocks.PrismaPg.mockReset().mockImplementation(function () {
    return { adapterName: "pg" };
  });
});

afterEach(() => {
  removeDevtoolsSink();
  vi.unstubAllEnvs();
  delete globalHolder.prisma;
  delete globalHolder.authPrisma;
});

describe("prisma client creation", () => {
  it("creates the client with the adapter and minimal error format in production", async () => {
    await loadPrisma("production");

    expect(mocks.PrismaClient).toHaveBeenCalledTimes(1);
    expect(mocks.PrismaClient).toHaveBeenCalledWith({
      adapter: { adapterName: "pg" },
      errorFormat: "minimal",
    });
    expect(mocks.baseClient.$on).not.toHaveBeenCalled();
  });

  it("creates the client with the adapter and minimal error format under test", async () => {
    await loadPrisma("test");

    expect(mocks.PrismaClient).toHaveBeenCalledWith({
      adapter: { adapterName: "pg" },
      errorFormat: "minimal",
    });
    expect(mocks.baseClient.$on).not.toHaveBeenCalled();
  });

  it("emits query events as events in development", async () => {
    await loadPrisma("development");

    expect(mocks.PrismaClient.mock.calls[0]?.[0]).not.toHaveProperty(
      "errorFormat",
    );
    expect(mocks.PrismaClient).toHaveBeenCalledWith({
      adapter: { adapterName: "pg" },
      log: [{ emit: "event", level: "query" }],
    });
  });

  it("listens on the base client before extending it with the archive filter, then the tenant scope, then the profile backstop", async () => {
    const { prisma } = await loadPrisma("development");

    expect(mocks.baseClient.$on).toHaveBeenCalledWith(
      "query",
      expect.any(Function),
    );
    expect(mocks.baseClient.$extends).toHaveBeenCalledWith({
      name: "archive-sentinel",
    });
    expect(mocks.baseClient.$extends).not.toHaveBeenCalledWith({
      name: "tenant-scope-sentinel",
    });
    expect(mocks.archivedClient.$extends.mock.calls).toEqual([
      [{ name: "tenant-scope-sentinel" }],
    ]);
    expect(mocks.tenantScopedClient.$extends.mock.calls).toEqual([
      [{ name: "user-profile-sentinel" }],
    ]);
    expect(prisma).toEqual({ extended: true });
    expect(mocks.baseClient.$on.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.baseClient.$extends.mock.invocationCallOrder[0],
    );
  });

  it("reuses the cached client instead of creating another", async () => {
    await loadPrisma("development");
    vi.resetModules();
    await import("../prisma");

    expect(mocks.PrismaClient).toHaveBeenCalledTimes(1);
  });

  it("gives better-auth its own client on the same base, with the profile backstop and without the request scope", async () => {
    const { authPrisma } = await loadPrisma("production");

    expect(mocks.baseClient.$extends).toHaveBeenCalledWith({
      name: "auth-tenant-scope-sentinel",
    });
    expect(mocks.authScopedClient.$extends).toHaveBeenCalledTimes(1);
    expect(mocks.authScopedClient.$extends).toHaveBeenCalledWith({
      name: "user-profile-sentinel",
    });
    expect(authPrisma).toEqual({ extendedForAuth: true });
    expect(mocks.PrismaClient).toHaveBeenCalledTimes(1);
    expect(mocks.PrismaPg).toHaveBeenCalledTimes(1);
  });

  it("listens for queries once although two clients share the base", async () => {
    await loadPrisma("development");

    expect(
      mocks.baseClient.$on.mock.calls.filter(([name]) => name === "query"),
    ).toHaveLength(1);
  });

  it("every copy of the module hands out the same two clients", async () => {
    const first = await loadPrisma("production");
    vi.resetModules();
    const second = await import("../prisma");

    expect(first.authPrisma).toEqual({ extendedForAuth: true });
    expect(second.authPrisma).toBe(first.authPrisma);
    expect(second.prisma).toBe(first.prisma);
  });

  it("makes both clients again when the cached client is gone", async () => {
    const first = await loadPrisma("production");
    const second = await loadPrisma("production");

    expect(mocks.PrismaClient).toHaveBeenCalledTimes(2);
    expect(second.prisma).not.toBe(first.prisma);
    expect(second.authPrisma).toEqual({ extendedForAuth: true });
    expect(second.authPrisma).not.toBe(first.authPrisma);
  });

  it("makes both clients again when only the cached client of better-auth is gone", async () => {
    const first = await loadPrisma("production");
    vi.resetModules();
    delete globalHolder.authPrisma;
    const second = await import("../prisma");

    expect(second.authPrisma).toEqual({ extendedForAuth: true });
    expect(second.prisma).toEqual({ extended: true });
    expect(second.prisma).not.toBe(first.prisma);
    expect(mocks.PrismaClient).toHaveBeenCalledTimes(2);
  });
});

describe("prisma query event recording", () => {
  it("records a query entry with sql, duration, target and params", async () => {
    await loadPrisma("development");
    const record = vi.fn();
    installDevtoolsSink({ record }, () => undefined);

    registeredQueryHandler()({
      query: 'SELECT "id" FROM "organizations" WHERE "id" = $1',
      duration: 7,
      target: "quaint::connector::metrics",
      params: '["x"]',
    });

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith("query", {
      sql: 'SELECT "id" FROM "organizations" WHERE "id" = $1',
      durationMs: 7,
      target: "quaint::connector::metrics",
      params: ["x"],
    });
  });

  it("records Prisma's JSON string params as the parsed array", async () => {
    await loadPrisma("development");
    const record = vi.fn();
    installDevtoolsSink({ record }, () => undefined);

    registeredQueryHandler()({
      query: "SELECT 1",
      duration: 1,
      target: "t",
      params: '["org-1",1,0]',
    });

    expect(record).toHaveBeenCalledWith("query", {
      sql: "SELECT 1",
      durationMs: 1,
      target: "t",
      params: ["org-1", 1, 0],
    });
  });

  it("keeps params that are not valid JSON as the original string", async () => {
    await loadPrisma("development");
    const record = vi.fn();
    installDevtoolsSink({ record }, () => undefined);

    registeredQueryHandler()({
      query: "SELECT 1",
      duration: 1,
      target: "t",
      params: "[unterminated",
    });

    expect(record).toHaveBeenCalledWith("query", {
      sql: "SELECT 1",
      durationMs: 1,
      target: "t",
      params: "[unterminated",
    });
  });

  it("does nothing and reads nothing from the event without a sink", async () => {
    await loadPrisma("development");
    const event = {
      get query(): string {
        throw new Error("event read without a sink");
      },
      get duration(): number {
        throw new Error("event read without a sink");
      },
      get target(): string {
        throw new Error("event read without a sink");
      },
      get params(): string {
        throw new Error("event read without a sink");
      },
    };

    expect(() => registeredQueryHandler()(event)).not.toThrow();
  });

  it("does not throw when the sink throws", async () => {
    await loadPrisma("development");
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink failed");
        },
      },
      () => undefined,
    );

    expect(() =>
      registeredQueryHandler()({
        query: "SELECT 1",
        duration: 1,
        target: "t",
        params: "[]",
      }),
    ).not.toThrow();
  });
});
