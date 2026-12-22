import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { createUser, resetDatabase } from "@/test/integration/database";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);

async function runAdminCreate(args: string[]): Promise<string> {
  const { stdout } = await promisify(execFile)(
    path.join(repoRoot, "node_modules/.bin/tsx"),
    ["scripts/admin-create.ts", ...args],
    { cwd: repoRoot, env: { ...process.env } },
  );
  return stdout;
}

function accountRows() {
  return prisma.accountAuditLog.findMany({
    omit: { id: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
}

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the account row of a role raised by the admin:create script", () => {
  it.each([
    ["user", "admin"],
    ["user", "superadmin"],
    ["admin", "superadmin"],
  ] as const)(
    "from %s to %s is stored once about the account, without an actor",
    async (previousRole, role) => {
      const anna = await createUser({
        email: "anna@example.com",
        role: previousRole,
      });

      const stdout = await runAdminCreate([
        "--email",
        "anna@example.com",
        "--role",
        role,
        "--yes",
      ]);

      expect(stdout).toContain("Administrator anna@example.com is ready");
      expect(await accountRows()).toEqual([
        {
          subjectUserId: anna.id,
          actorUserId: null,
          impersonatedBy: null,
          action: "user.role_changed",
          oldData: { role: previousRole },
          newData: { role },
          channel: "WEB",
        },
      ]);
    },
  );

  it("is not stored when the account already has a higher role", async () => {
    await createUser({ email: "anna@example.com", role: "superadmin" });

    await runAdminCreate([
      "--email",
      "anna@example.com",
      "--role",
      "admin",
      "--yes",
    ]);

    expect(await accountRows()).toEqual([]);
  });

  it("is not stored for a new account", async () => {
    const stdout = await runAdminCreate([
      "--email",
      "anna@example.com",
      "--password",
      "password-1234",
      "--role",
      "superadmin",
    ]);

    expect(stdout).toContain("Created administrator anna@example.com");
    expect(await accountRows()).toEqual([]);
  });
});
