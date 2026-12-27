// @vitest-environment node
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import globalSetup from "../global-setup";

const appEnvOverride = vi.hoisted(() => ({
  values: {} as Record<string, string>,
}));

vi.mock("node:child_process", () => ({ execFileSync: vi.fn() }));

vi.mock("../helpers", () => ({ clearMailbox: vi.fn(async () => {}) }));

vi.mock("../env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../env")>();
  return {
    ...actual,
    appEnv: (options: Parameters<typeof actual.appEnv>[0]) => ({
      ...actual.appEnv(options),
      ...appEnvOverride.values,
    }),
  };
});

const E2E_DATABASE = "postgresql://u:p@localhost:5432/app_e2e";

function commandsRun(): string[][] {
  return vi
    .mocked(execFileSync)
    .mock.calls.map(([command, args]) => [command, ...(args ?? [])]);
}

afterEach(() => {
  appEnvOverride.values = {};
  vi.unstubAllEnvs();
});

describe("e2e globalSetup: database reset guard", () => {
  it("refuses app_e2e when the server env has TARGET_ENV=local and runs no command", async () => {
    appEnvOverride.values = { DATABASE_URL: E2E_DATABASE, TARGET_ENV: "local" };

    await expect(globalSetup()).rejects.toThrow(
      new Error(
        'E2E resets the database, so TARGET_ENV must be e2e (got: "local")',
      ),
    );
    expect(commandsRun()).toEqual([]);
  });

  it("refuses app_e2e when the server env has TARGET_ENV=production even if the shell says e2e", async () => {
    vi.stubEnv("TARGET_ENV", "e2e");
    appEnvOverride.values = {
      DATABASE_URL: E2E_DATABASE,
      TARGET_ENV: "production",
    };

    await expect(globalSetup()).rejects.toThrow(
      new Error(
        'E2E resets the database, so TARGET_ENV must be e2e (got: "production")',
      ),
    );
    expect(commandsRun()).toEqual([]);
  });

  it("refuses a database without the _e2e suffix even with TARGET_ENV=e2e", async () => {
    appEnvOverride.values = {
      DATABASE_URL: "postgresql://u:p@localhost:5432/app",
      TARGET_ENV: "e2e",
    };

    await expect(globalSetup()).rejects.toThrow(/_e2e/);
    expect(commandsRun()).toEqual([]);
  });

  it("resets app_e2e when the server env has TARGET_ENV=e2e, while the test shell has TARGET_ENV=test", async () => {
    vi.stubEnv("TARGET_ENV", "test");
    appEnvOverride.values = { DATABASE_URL: E2E_DATABASE, TARGET_ENV: "e2e" };

    await globalSetup();

    const [reset] = commandsRun();
    expect(reset?.slice(0, 3)).toEqual(["npx", "prisma", expect.any(String)]);
    expect(commandsRun()).toHaveLength(3);
  });

  it("resets with the real appEnv, which starts the servers with TARGET_ENV=e2e", async () => {
    appEnvOverride.values = { DATABASE_URL: E2E_DATABASE };

    await globalSetup();

    expect(commandsRun()).toHaveLength(3);
    const [, , options] = vi.mocked(execFileSync).mock.calls[0] ?? [];
    expect(options).toMatchObject({
      env: { TARGET_ENV: "e2e", DATABASE_URL: E2E_DATABASE },
    });
  });
});

describe("e2e globalSetup: job queues", () => {
  it("purges the job queues right after the database reset and never forces", async () => {
    appEnvOverride.values = { DATABASE_URL: E2E_DATABASE };

    await globalSetup();

    expect(commandsRun()[1]).toEqual([
      "npm",
      "run",
      "--if-present",
      "jobs:purge",
      "--",
      "--yes",
    ]);
  });
});

describe("e2e globalSetup: the schema of the fixture build", () => {
  it("pushes the schema in E2E_PRISMA_SCHEMA right after the reset, to the same database", async () => {
    vi.stubEnv("E2E_PRISMA_SCHEMA", ".e2e-build/prisma/schema");
    appEnvOverride.values = { DATABASE_URL: E2E_DATABASE };

    await globalSetup();

    const [reset, push, purge] = commandsRun();
    expect(reset?.slice(0, 2)).toEqual(["npx", "prisma"]);
    expect(push).toEqual([
      "npx",
      "prisma",
      "db",
      "push",
      "--schema",
      ".e2e-build/prisma/schema",
    ]);
    expect(purge?.slice(0, 4)).toEqual([
      "npm",
      "run",
      "--if-present",
      "jobs:purge",
    ]);
    expect(commandsRun()).toHaveLength(4);
    const [, , options] = vi.mocked(execFileSync).mock.calls[1] ?? [];
    expect(options).toMatchObject({
      env: { TARGET_ENV: "e2e", DATABASE_URL: E2E_DATABASE },
    });
  });

  it.each([undefined, ""])(
    "pushes no other schema when E2E_PRISMA_SCHEMA is %j",
    async (schema) => {
      vi.stubEnv("E2E_PRISMA_SCHEMA", schema);
      appEnvOverride.values = { DATABASE_URL: E2E_DATABASE };

      await globalSetup();

      expect(commandsRun()).toHaveLength(3);
      expect(commandsRun().flat()).not.toContain("--schema");
    },
  );

  it("pushes nothing to a database that is not for e2e", async () => {
    vi.stubEnv("E2E_PRISMA_SCHEMA", ".e2e-build/prisma/schema");
    appEnvOverride.values = {
      DATABASE_URL: "postgresql://u:p@localhost:5432/app",
      TARGET_ENV: "e2e",
    };

    await expect(globalSetup()).rejects.toThrow(/_e2e/);
    expect(commandsRun()).toEqual([]);
  });
});

describe("e2e globalSetup: the first administrator", () => {
  it("creates it in UTC, whatever the timezone of the computer is", async () => {
    vi.stubEnv("TZ", "Europe/Warsaw");
    appEnvOverride.values = { DATABASE_URL: E2E_DATABASE };

    await globalSetup();

    const adminCreate = vi
      .mocked(execFileSync)
      .mock.calls.filter(([, args]) =>
        args?.includes("scripts/admin-create.ts"),
      );
    expect(adminCreate).toHaveLength(1);
    expect(adminCreate[0]?.[2]).toMatchObject({
      env: { TZ: "UTC", TARGET_ENV: "e2e", DATABASE_URL: E2E_DATABASE },
    });
  });
});
