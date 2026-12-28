import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    auth: { magicLink: true, password: { enabled: false } },
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      operator: {
        label: { en: "Operator", pl: "Operator" },
        base: "admin",
        permissions: [],
      },
    },
  },
}));

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import {
  accountTables,
  CORRECT_HORSE_HASH,
  credentialsOf,
  importFile,
  MAREK,
  MAREK_ID,
  MAREK_WITH_HASH,
  membershipsOf,
  ORG_A,
  peopleFile,
  PIOTR_BLOCKED,
  seedPeopleWorld,
} from "./admin-import-users.fixture";

beforeEach(async () => {
  await resetDatabase();
  await seedPeopleWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("importPeople in a project with passwords switched off", () => {
  it.each([
    ["an active person", MAREK_WITH_HASH],
    ["a blocked person", PIOTR_BLOCKED],
  ])("refuses a file with a hash of %s", async (_name, row) => {
    const before = await accountTables();

    const report = await importFile(
      peopleFile({ ...MAREK, sourceId: "21", email: "new@example.com" }, row),
    );

    expect(report).toMatchObject({
      created: 0,
      problems: [
        {
          row: 2,
          field: "passwordHash",
          message:
            "passwords are switched off in this project, so leave it out",
        },
      ],
      users: {},
    });
    expect(JSON.stringify(report)).not.toContain(CORRECT_HORSE_HASH);
    expect(await accountTables()).toEqual(before);
  });

  it("imports a person without a hash, with no credential account", async () => {
    await expect(importFile(peopleFile(MAREK))).resolves.toMatchObject({
      created: 1,
      problems: [],
    });
    expect(await credentialsOf(MAREK_ID)).toEqual([]);
  });
});

describe("importPeople in a project with its own organization roles", () => {
  it("gives a person a role that the project declares", async () => {
    await expect(
      importFile(peopleFile({ ...MAREK, role: "operator" })),
    ).resolves.toMatchObject({ created: 1, roles: { operator: 1 } });
    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "operator" },
    ]);
  });

  it("refuses a role that the project does not declare", async () => {
    const before = await accountTables();

    await expect(
      importFile(peopleFile({ ...MAREK, role: "former-operator" })),
    ).resolves.toMatchObject({
      created: 0,
      problems: [{ row: 1, field: "role" }],
    });
    expect(await accountTables()).toEqual(before);
  });
});
