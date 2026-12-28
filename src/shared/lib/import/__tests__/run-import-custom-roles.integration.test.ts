import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      operator: {
        label: { en: "Operator", pl: "Operator" },
        base: "admin",
        permissions: [],
      },
      assistant: {
        label: { en: "Assistant", pl: "Asystent" },
        base: "member",
        permissions: [],
      },
    },
  },
}));

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { rowsOfOrganization } from "@/test/integration/organization-rows";
import { runImport } from "../run-import";
import {
  ORG_A,
  ORG_B,
  seedImportWorld,
  setupsImport,
  setupTitlesOf,
  THREE_ROWS,
  type ImportWorld,
} from "./import-world.fixture";

let world: ImportWorld;
let rowsOfB: Awaited<ReturnType<typeof rowsOfOrganization>>;

async function importAsMarekWith(role: string) {
  await prisma.member.updateMany({
    where: { organizationId: ORG_A, userId: world.marek },
    data: { role },
  });
  return runImport(setupsImport, {
    organizationId: ORG_A,
    actorUserId: world.marek,
    rows: { setups: THREE_ROWS },
    dryRun: false,
  });
}

beforeEach(async () => {
  await resetDatabase();
  world = await seedImportWorld();
  rowsOfB = await rowsOfOrganization(ORG_B);
});

afterEach(async () => {
  expect(await rowsOfOrganization(ORG_B)).toEqual(rowsOfB);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an import by a person with a role of the project", () => {
  it("runs for a role that is based on admin", async () => {
    await expect(importAsMarekWith("operator")).resolves.toMatchObject({
      created: 3,
      failure: null,
    });
    expect(await setupTitlesOf(ORG_A)).toEqual(["first", "second", "third"]);
  });

  it.each([
    ["a role that is based on member", "assistant"],
    ["a role that is no longer declared", "former-operator"],
  ])("is refused for %s", async (_name, role) => {
    await expect(importAsMarekWith(role)).rejects.toMatchObject({
      name: "ImportRefusedError",
      reason: "actor-not-allowed",
    });
    expect(await setupTitlesOf(ORG_A)).toEqual([]);
  });
});
