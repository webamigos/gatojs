import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { resetDatabase } from "@/test/integration/database";
import {
  ANNA,
  importFile,
  MAREK,
  MAREK_BLOCKED,
  MAREK_ID,
  ORG_A,
  ORG_B,
  peopleFile,
  PIOTR_BLOCKED,
  PIOTR_ID,
  seedPeopleWorld,
  type PeopleWorld,
} from "../../../../scripts/__tests__/admin-import-users.fixture";
import {
  pauseWriteFor,
  startImportProcess,
} from "../../../../scripts/__tests__/admin-import-users-process.fixture";

let world: PeopleWorld;

beforeEach(async () => {
  await resetDatabase();
  world = await seedPeopleWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function organizationRows(entityId: string) {
  return withoutTenantScope("test: entries about one person", () =>
    prisma.auditLog.findMany({
      where: { entityId },
      orderBy: { createdAt: "asc" },
      select: { organizationId: true, userId: true, action: true },
    }),
  );
}

function accountRows(subjectUserId: string) {
  return prisma.accountAuditLog.findMany({
    where: { subjectUserId },
    select: { action: true, actorUserId: true },
  });
}

describe("the audit of an import of people", () => {
  it("has the suspension once in the organization of the run and once in the account log", async () => {
    await importFile(peopleFile(ANNA, MAREK));
    await prisma.member.create({
      data: { organizationId: ORG_B, userId: MAREK_ID, role: "member" },
    });

    await importFile(peopleFile(ANNA, MAREK_BLOCKED), {
      actorEmail: "admin@example.com",
    });

    expect(await organizationRows(MAREK_ID)).toEqual([
      { organizationId: ORG_A, userId: world.olga, action: "user.imported" },
      { organizationId: ORG_A, userId: world.admin, action: "user.suspended" },
    ]);
    expect(await accountRows(MAREK_ID)).toEqual([
      { action: "user.suspended", actorUserId: world.admin },
    ]);
  });

  it("has no suspension for a person who is created as blocked", async () => {
    await importFile(peopleFile(PIOTR_BLOCKED));

    expect(await organizationRows(PIOTR_ID)).toEqual([
      { organizationId: ORG_A, userId: world.olga, action: "user.imported" },
    ]);
    expect(await accountRows(PIOTR_ID)).toEqual([]);
  });

  it("keeps the entry of a person when a stop signal comes while it is written", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "import-audit-"));
    const file = path.join(directory, "people.json");
    fs.writeFileSync(file, JSON.stringify(peopleFile(MAREK, PIOTR_BLOCKED)));
    const { host, pathname } = new URL(process.env.DATABASE_URL ?? "");
    const paused = await pauseWriteFor("audit_logs", "entity_id", MAREK_ID);
    const child = startImportProcess([
      "--file",
      file,
      "--organization",
      "acme",
      "--actor",
      "olga@example.com",
      "--apply",
      "--target",
      `${host}${pathname}`,
    ]);
    try {
      await paused.reached();
      child.signal("SIGINT");
      // WHY: a slow child could start the next person before it handles the signal.
      await child.printed(/Stopping after the current person/);
      await paused.goOn();

      expect((await child.finished()).exitCode).toBe(1);
      expect(await organizationRows(MAREK_ID)).toEqual([
        { organizationId: ORG_A, userId: world.olga, action: "user.imported" },
      ]);
      expect(await prisma.user.count({ where: { id: PIOTR_ID } })).toBe(0);
    } finally {
      await child.stop();
      await paused.remove();
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
