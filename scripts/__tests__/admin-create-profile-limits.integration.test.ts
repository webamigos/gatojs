import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  moduleSetups: [],
}));

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { adminCreate } from "../lib/admin-create";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const NAME_OF_101 = "a".repeat(101);

type CliResult = { code: number; stdout: string; stderr: string };

function exitCodeOf(error: { code?: unknown } | null): number {
  if (error === null) {
    return 0;
  }
  return typeof error.code === "number" ? error.code : 1;
}

function runCli(args: string[]): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = execFile(
      path.join(repoRoot, "node_modules/.bin/tsx"),
      ["scripts/admin-create.ts", ...args],
      { cwd: repoRoot, env: { ...process.env } },
      (error, stdout, stderr) => {
        resolve({ code: exitCodeOf(error), stdout, stderr });
      },
    );
    child.stdin?.end("");
  });
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("admin:create name limit", () => {
  it.each([
    ["a 101-character name", NAME_OF_101],
    ["a name with a line break inside", "Ann\nBob"],
    ["a name with a bell character", "Ann\u0007"],
  ])(
    "adminCreate with %s fails with INVALID_NAME and creates no user",
    async (_label, name) => {
      const error = await rejection(
        adminCreate({
          email: "a@example.com",
          password: "password-1234",
          name,
          yes: true,
          interactive: false,
          confirm: async () => true,
        }),
      );

      expect(error).toMatchObject({
        status: "BAD_REQUEST",
        statusCode: 400,
        body: { code: "INVALID_NAME" },
      });
      expect(
        await prisma.user.count({ where: { email: "a@example.com" } }),
      ).toBe(0);
    },
  );

  it("the CLI with a 101-character name exits non-zero and creates no user", async () => {
    const result = await runCli([
      "--email",
      "a@example.com",
      "--password",
      "password-1234",
      "--name",
      NAME_OF_101,
    ]);

    expect(result.code).not.toBe(0);
    expect(result.stderr).not.toContain(NAME_OF_101);
    expect(result.stdout).not.toContain("Created administrator");
    expect(await prisma.user.count({ where: { email: "a@example.com" } })).toBe(
      0,
    );
  });

  it("the CLI with a 100-character name creates the administrator", async () => {
    const name = "b".repeat(100);

    const result = await runCli([
      "--email",
      "b@example.com",
      "--password",
      "password-1234",
      "--name",
      name,
    ]);

    expect(result.code).toBe(0);
    const row = await prisma.user.findUniqueOrThrow({
      where: { email: "b@example.com" },
      select: { name: true },
    });
    expect(row).toEqual({ name });
  });
});
