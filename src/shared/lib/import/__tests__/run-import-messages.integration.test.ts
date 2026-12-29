import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { messagesUnavailable } = vi.hoisted(() => ({
  messagesUnavailable: new Error("messages unavailable"),
}));

vi.mock("@/i18n/load-messages", () => ({
  loadMessages: async () => {
    throw messagesUnavailable;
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
  setupsOf,
  THREE_ROWS,
  type ImportWorld,
} from "./import-world.fixture";

let world: ImportWorld;
let rowsOfB: Awaited<ReturnType<typeof rowsOfOrganization>>;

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

describe("an import whose messages cannot be loaded", () => {
  it.each([
    ["a dry run", true],
    ["a real run", false],
  ])(
    "rejects with the error of the messages in %s and leaves no imported row, though every row would be saved",
    async (_name, dryRun) => {
      await expect(
        runImport(setupsImport, {
          organizationId: ORG_A,
          actorUserId: world.anna,
          rows: { setups: THREE_ROWS },
          dryRun,
        }),
      ).rejects.toBe(messagesUnavailable);

      expect(await setupsOf(ORG_A)).toEqual([]);
    },
  );
});
