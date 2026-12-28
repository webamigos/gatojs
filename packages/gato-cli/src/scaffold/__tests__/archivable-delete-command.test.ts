import { afterAll, describe, expect, it } from "vitest";
import { removeTempDirs } from "../../__tests__/helpers.js";
import {
  ARCHIVABLE_ORDER_BLOCK,
  ARCHIVABLE_ORDER_ITEM_BLOCK,
  DELETE_ARCHIVABLE_ORDER_COMMAND,
  DELETE_ORDER_COMMAND,
  makeArchiveProject,
  ORDER_BLOCK,
  ORDER_WITH_REASON_BLOCK,
} from "./archive-project.js";
import { read, runOk } from "./archive-runner.js";

const COMMANDS = "src/features/shop/services/commands";
const DELETE_ORDER = [
  "command",
  "shop",
  "delete-order",
  "--kind",
  "delete",
  "--model",
  "Order",
];

afterAll(async () => {
  await removeTempDirs();
});

async function deleteCommandFor(prisma: string): Promise<string> {
  const dir = await makeArchiveProject({ prisma });
  await runOk(dir, DELETE_ORDER);
  return read(dir, `${COMMANDS}/delete-order-command.ts`);
}

describe("gato new command --kind delete", () => {
  it.each([
    ["with the two archive columns", ARCHIVABLE_ORDER_BLOCK],
    ["with a reason column too", ORDER_WITH_REASON_BLOCK],
    [
      "whose organization can be empty",
      ARCHIVABLE_ORDER_BLOCK.replace(
        "organizationId String ",
        "organizationId String?",
      ),
    ],
    [
      "next to a model without them",
      `${ARCHIVABLE_ORDER_BLOCK}\n${ORDER_BLOCK.replaceAll("Order ", "Tag ").replace('"orders"', '"tags"')}`,
    ],
  ])(
    "says that it means archived rows too for a model %s",
    async (_case, prisma) => {
      expect(await deleteCommandFor(prisma)).toBe(
        DELETE_ARCHIVABLE_ORDER_COMMAND,
      );
    },
  );

  it.each([
    ["without archive columns", ORDER_BLOCK],
    [
      "with archivedAt only",
      ARCHIVABLE_ORDER_BLOCK.replace(/ {2}archivedById .*\n/, ""),
    ],
    [
      "with archivedById only",
      ARCHIVABLE_ORDER_BLOCK.replace(/ {2}archivedAt .*\n/, ""),
    ],
    [
      "next to an archivable model",
      `${ORDER_BLOCK}\n${ARCHIVABLE_ORDER_ITEM_BLOCK}`,
    ],
  ])("stays as it was for a model %s", async (_case, prisma) => {
    expect(await deleteCommandFor(prisma)).toBe(DELETE_ORDER_COMMAND);
  });
});

describe("gato new command --kind create and update for an archivable model", () => {
  it.each([
    ["create", "      data: { organizationId: context.organizationId },\n"],
    [
      "update",
      "      where: { id, organizationId: context.organizationId },\n      data: { updatedAt: new Date() },\n",
    ],
  ])(
    "says nothing about the archive in the %s command, because the filter does it",
    async (kind, arguments_) => {
      const dir = await makeArchiveProject({ prisma: ORDER_WITH_REASON_BLOCK });
      await runOk(dir, ["command", "shop", `${kind}-order`, "--kind", kind]);

      const source = await read(dir, `${COMMANDS}/${kind}-order-command.ts`);
      expect(source).toContain(arguments_);
      expect(source).not.toMatch(/archive/i);
    },
  );
});
