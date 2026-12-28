// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  PrismaClient: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@prisma/adapter-pg", () => ({ PrismaPg: vi.fn() }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: mocks.warn, error: vi.fn() },
}));
vi.mock("@/shared/lib/archive/archive-extension", () => ({
  archiveExtension: { name: "archive" },
}));
vi.mock("@/shared/lib/tenant-scope/tenant-scope-extension", () => ({
  tenantScopeExtension: { name: "app" },
  authTenantScopeExtension: { name: "auth" },
}));
vi.mock("@/shared/lib/auth/user-profile-prisma-extension", () => ({
  userProfileExtension: { name: "profile" },
}));

const ITEM = {
  ModelName: { Item: "Item" },
  ItemScalarFieldEnum: { id: "id", name: "name" },
};
const ITEM_WITH_NUMBER = {
  ModelName: { Item: "Item" },
  ItemScalarFieldEnum: { id: "id", name: "name", number: "number" },
};
const ITEM_AND_LOAN = {
  ModelName: { Item: "Item", Loan: "Loan" },
  ItemScalarFieldEnum: { id: "id", name: "name" },
  LoanScalarFieldEnum: { id: "id" },
};

const globalHolder = globalThis as unknown as Record<string, unknown>;
let globalNames: string[] = [];

let disconnects: ReturnType<typeof vi.fn>[] = [];

function disconnectCalls(): number[] {
  return disconnects.map((disconnect) => disconnect.mock.calls.length);
}

function forgetNewGlobals() {
  for (const name of Object.keys(globalHolder)) {
    if (!globalNames.includes(name)) {
      delete globalHolder[name];
    }
  }
}

async function load(nodeEnv: string, generated: object) {
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.resetModules();
  vi.doMock("@/generated/prisma/client", () => ({
    Prisma: { ...generated },
    PrismaClient: mocks.PrismaClient,
  }));
  const { prisma, authPrisma, clientDatabaseUrl } = await import("../prisma");
  return {
    prisma: prisma as unknown,
    authPrisma: authPrisma as unknown,
    clientDatabaseUrl,
  };
}

beforeEach(() => {
  delete globalHolder.prisma;
  delete globalHolder.authPrisma;
  globalNames = Object.keys(globalHolder);
  disconnects = [];
  mocks.warn.mockReset();
  mocks.PrismaClient.mockReset().mockImplementation(function () {
    const generation = disconnects.length + 1;
    const $disconnect = vi.fn(() => Promise.resolve());
    disconnects.push($disconnect);
    const extended = (label: string): object => ({
      $on: vi.fn(),
      $disconnect,
      label,
      $extends: ({ name }: { name: string }) =>
        extended(
          ["app", "auth"].includes(name) ? `${name} ${generation}` : label,
        ),
    });
    return extended("base");
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("@/generated/prisma/client");
  vi.resetModules();
  forgetNewGlobals();
});

describe("the database client when the module loads again in development", () => {
  it("stays when the generated client is the same", async () => {
    const first = await load("development", ITEM);
    const second = await load("development", ITEM);

    expect(mocks.PrismaClient).toHaveBeenCalledTimes(1);
    expect(second.prisma).toBe(first.prisma);
    expect(second.authPrisma).toBe(first.authPrisma);
    expect(disconnectCalls()).toEqual([0]);
  });

  it.each([
    ["a new model", ITEM_AND_LOAN],
    ["a new column", ITEM_WITH_NUMBER],
  ])(
    "is replaced for the app and for better-auth after %s, and the old one is closed once",
    async (_change, generated) => {
      const first = await load("development", ITEM);
      const second = await load("development", generated);

      expect(first.prisma).toMatchObject({ label: "app 1" });
      expect(first.authPrisma).toMatchObject({ label: "auth 1" });
      expect(second.prisma).toMatchObject({ label: "app 2" });
      expect(second.authPrisma).toMatchObject({ label: "auth 2" });
      expect(mocks.PrismaClient).toHaveBeenCalledTimes(2);
      expect(disconnectCalls()).toEqual([1, 0]);
      expect(mocks.warn).not.toHaveBeenCalled();
    },
  );

  it("is not replaced again by a third load with the same generated client", async () => {
    await load("development", ITEM);
    const second = await load("development", ITEM_AND_LOAN);
    const third = await load("development", ITEM_AND_LOAN);

    expect(third.prisma).toBe(second.prisma);
    expect(third.authPrisma).toBe(second.authPrisma);
    expect(mocks.PrismaClient).toHaveBeenCalledTimes(2);
    expect(disconnectCalls()).toEqual([1, 0]);
  });

  it("does not wait until the old one is closed", async () => {
    await load("development", ITEM);
    disconnects[0].mockReturnValue(new Promise(() => {}));

    const second = await load("development", ITEM_AND_LOAN);

    expect(second.prisma).toMatchObject({ label: "app 2" });
    expect(disconnectCalls()).toEqual([1, 0]);
  });

  it("loads with a warning that carries the error when the old one cannot be closed", async () => {
    const unhandled = vi.fn();
    const closed = new Error("closed");
    process.on("unhandledRejection", unhandled);
    try {
      await load("development", ITEM);
      disconnects[0].mockRejectedValue(closed);

      const second = await load("development", ITEM_AND_LOAN);

      expect(second.prisma).toMatchObject({ label: "app 2" });
      await vi.waitFor(() => expect(mocks.warn).toHaveBeenCalledTimes(1));
      const [message, attributes] = mocks.warn.mock.calls[0];
      expect(message).toBe("Could not close the previous database client");
      expect(attributes).toEqual({ error: closed });
      expect(attributes.error).toBe(closed);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });
});

describe("the database client when the module loads again outside development", () => {
  it.each(["production", "test"])(
    "stays in %s although the generated client has another model",
    async (nodeEnv) => {
      const first = await load(nodeEnv, ITEM);
      const second = await load(nodeEnv, ITEM_AND_LOAN);

      expect(second.prisma).toBe(first.prisma);
      expect(second.authPrisma).toBe(first.authPrisma);
      expect(mocks.PrismaClient).toHaveBeenCalledTimes(1);
      expect(disconnectCalls()).toEqual([0]);
    },
  );
});

describe("the address of the database client", () => {
  const FIRST = "postgresql://first.example.com:5432/app";
  const SECOND = "postgresql://second.example.com:5432/app";

  it.each(["development", "production", "test"])(
    "is the one the client was created with in %s, also after DATABASE_URL changes",
    async (nodeEnv) => {
      vi.stubEnv("DATABASE_URL", FIRST);
      const first = await load(nodeEnv, ITEM);
      vi.stubEnv("DATABASE_URL", SECOND);
      const second = await load(nodeEnv, ITEM);

      expect(first.clientDatabaseUrl).toBe(
        "postgresql://first.example.com:5432/app",
      );
      expect(second.prisma).toBe(first.prisma);
      expect(second.clientDatabaseUrl).toBe(
        "postgresql://first.example.com:5432/app",
      );
    },
  );

  it("is the new one when the client is replaced in development, and stays so", async () => {
    vi.stubEnv("DATABASE_URL", FIRST);
    await load("development", ITEM);
    vi.stubEnv("DATABASE_URL", SECOND);
    const replaced = await load("development", ITEM_AND_LOAN);
    vi.stubEnv("DATABASE_URL", FIRST);
    const cached = await load("development", ITEM_AND_LOAN);

    expect(replaced.prisma).toMatchObject({ label: "app 2" });
    expect(replaced.clientDatabaseUrl).toBe(
      "postgresql://second.example.com:5432/app",
    );
    expect(cached.prisma).toBe(replaced.prisma);
    expect(cached.clientDatabaseUrl).toBe(
      "postgresql://second.example.com:5432/app",
    );
  });

  it.each(["development", "production"])(
    "stays undefined in %s when DATABASE_URL is set only after the client was created",
    async (nodeEnv) => {
      vi.stubEnv("DATABASE_URL", undefined);
      await load(nodeEnv, ITEM);
      vi.stubEnv("DATABASE_URL", SECOND);
      const second = await load(nodeEnv, ITEM);

      expect(mocks.PrismaClient).toHaveBeenCalledTimes(1);
      expect(second).toHaveProperty("clientDatabaseUrl", undefined);
    },
  );
});
