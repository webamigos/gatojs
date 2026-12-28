import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { removeTempDirs } from "../../__tests__/helpers.js";
import {
  ARCHIVABLE_ORDER_BLOCK,
  makeArchiveProject,
  ORDER_ARCHIVE,
  ORDER_ARCHIVE_REQUIRED,
  ORDER_WITH_REASON_BLOCK,
} from "./archive-project.js";
import { expectRefusal, runGenerate, runOk } from "./archive-runner.js";

const DEFINITION = "src/features/shop/order-archive.ts";
const ARCHIVE_ORDER = ["command", "shop", "archive-order", "--kind", "archive"];
const RESTORE_ORDER = ["command", "shop", "restore-order", "--kind", "restore"];
const ARCHIVE_BUTTON =
  "Show ArchiveButton from @/shared/components/archive/archive-button with action={archiveOrderCommand}";
const RESTORE_BUTTON =
  "Show RestoreButton from @/shared/components/archive/restore-button with action={restoreOrderCommand}";

beforeEach(() => {
  runGenerate.mockClear();
});

afterAll(async () => {
  await removeTempDirs();
});

describe("gato new command --kind archive and restore: the button in the next steps", () => {
  it.each([
    [
      "a required reason",
      ORDER_WITH_REASON_BLOCK,
      ["--reason", "required"],
      `${ARCHIVE_BUTTON} and reason="required"`,
    ],
    [
      "an optional reason",
      ORDER_WITH_REASON_BLOCK,
      [],
      `${ARCHIVE_BUTTON} and reason="optional"`,
    ],
    ["no reason", ARCHIVABLE_ORDER_BLOCK, [], ARCHIVE_BUTTON],
  ])(
    "names ArchiveButton for a new definition with %s",
    async (_case, prisma, flags, line) => {
      const dir = await makeArchiveProject({ prisma });
      const report = await runOk(dir, [...ARCHIVE_ORDER, ...flags]);

      expect(report.nextSteps).toEqual([line, "npm run verify"]);
    },
  );

  it.each([
    [
      "a required reason",
      ORDER_ARCHIVE_REQUIRED,
      `${ARCHIVE_BUTTON} and reason="required"`,
    ],
    ["no reason", ORDER_ARCHIVE, ARCHIVE_BUTTON],
  ])(
    "follows an existing definition with %s, not the column",
    async (_case, definition, line) => {
      const dir = await makeArchiveProject({
        prisma: ORDER_WITH_REASON_BLOCK,
        files: { [DEFINITION]: definition },
      });
      const report = await runOk(dir, ARCHIVE_ORDER);

      expect(report.nextSteps).toEqual([line, "npm run verify"]);
    },
  );

  it("names RestoreButton, which takes no reason", async () => {
    const dir = await makeArchiveProject({ prisma: ORDER_WITH_REASON_BLOCK });
    const report = await runOk(dir, RESTORE_ORDER);

    expect(report.nextSteps).toEqual([RESTORE_BUTTON, "npm run verify"]);
  });
});

describe("gato new command: a name that clashes with the definition import", () => {
  it.each([
    ["archive", "archive-order"],
    ["restore", "restore-order"],
  ])(
    "refuses order-archive with --kind %s and suggests %s",
    async (kind, suggestion) => {
      await expectRefusal(
        await makeArchiveProject(),
        ["command", "shop", "order-archive", "--kind", kind],
        `Command name "order-archive" clashes with orderArchive in ${DEFINITION}; choose another name such as ${suggestion}`,
      );
    },
  );

  it("accepts order-archive with --kind custom, which imports no definition", async () => {
    await runOk(await makeArchiveProject(), [
      "command",
      "shop",
      "order-archive",
      "--kind",
      "custom",
    ]);
  });
});

describe("gato new command: a name that clashes with the core import", () => {
  it.each([
    ["archive", "run-archive", "runArchive", "archive-order"],
    ["restore", "run-restore", "runRestore", "restore-order"],
  ])(
    "refuses --kind %s %s and suggests another name",
    async (kind, name, runner, suggestion) => {
      await expectRefusal(
        await makeArchiveProject(),
        ["command", "shop", name, "--kind", kind],
        `Command name "${name}" clashes with ${runner} in src/shared/lib/archive/run-archive.ts; choose another name such as ${suggestion}`,
      );
    },
  );

  it.each([
    ["archive", "run-restore"],
    ["restore", "run-archive"],
    ["custom", "run-archive"],
  ])(
    "accepts --kind %s %s, which does not import that function",
    async (kind, name) => {
      await runOk(await makeArchiveProject(), [
        "command",
        "shop",
        name,
        "--kind",
        kind,
      ]);
    },
  );
});
