import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { removeTempDirs } from "../../__tests__/helpers.js";
import {
  ARCHIVABLE_ORDER_BLOCK,
  ARCHIVE_ORDER_COMMAND,
  makeArchiveProject,
  ORDER_ARCHIVE,
  ORDER_ARCHIVE_OPTIONAL,
  ORDER_ARCHIVE_REQUIRED,
  ORDER_BLOCK,
  ORDER_WITH_REASON_BLOCK,
} from "./archive-project.js";
import {
  expectNothingWritten,
  expectRefusal,
  read,
  run,
  runGenerate,
  runOk,
} from "./archive-runner.js";

const DEFINITION = "src/features/shop/order-archive.ts";
const ARCHIVE_COMMAND =
  "src/features/shop/services/commands/archive-order-command.ts";
const ARCHIVE_ORDER = ["command", "shop", "archive-order", "--kind", "archive"];
const RESTORE_ORDER = ["command", "shop", "restore-order", "--kind", "restore"];
const REASON_EXISTS =
  "src/features/shop/order-archive.ts already exists; set reason there";
const NO_REASON_COLUMN =
  'Model Order has no column archiveReason; add archiveReason String? @map("archive_reason") to it';
const ONLY_FOR_ARCHIVE = "--reason is only for --kind archive";

let projectDir: string;

beforeEach(async () => {
  runGenerate.mockClear();
  projectDir = await makeArchiveProject({ prisma: ORDER_WITH_REASON_BLOCK });
});

afterAll(async () => {
  await removeTempDirs();
});

describe("gato new command --kind archive: the reason in the definition", () => {
  it("is required with --reason required", async () => {
    await runOk(projectDir, [...ARCHIVE_ORDER, "--reason", "required"]);

    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE_REQUIRED);
  });

  it("is optional with --reason optional", async () => {
    await runOk(projectDir, [...ARCHIVE_ORDER, "--reason", "optional"]);

    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE_OPTIONAL);
  });

  it("is optional without --reason when the model has the column", async () => {
    await runOk(projectDir, ARCHIVE_ORDER);

    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE_OPTIONAL);
  });

  it("is optional when the restore command writes the definition", async () => {
    await runOk(projectDir, RESTORE_ORDER);

    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE_OPTIONAL);
  });

  it("is absent for a model without the column", async () => {
    const dir = await makeArchiveProject({ prisma: ARCHIVABLE_ORDER_BLOCK });
    await runOk(dir, ARCHIVE_ORDER);

    expect(await read(dir, DEFINITION)).toBe(ORDER_ARCHIVE);
  });

  it("does not change the command, so the event stays without it", async () => {
    await runOk(projectDir, [...ARCHIVE_ORDER, "--reason", "required"]);

    expect(await read(projectDir, ARCHIVE_COMMAND)).toBe(ARCHIVE_ORDER_COMMAND);
  });

  it.each([
    [
      [
        "command",
        "--reason",
        "required",
        "--kind",
        "archive",
        "shop",
        "archive-order",
      ],
    ],
    [
      [
        "command",
        "shop",
        "--reason=required",
        "archive-order",
        "--kind=archive",
      ],
    ],
  ])("takes --reason in any place: %j", async (argv) => {
    await runOk(projectDir, argv);

    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE_REQUIRED);
  });

  it("takes the last --reason, like every other option given twice", async () => {
    await runOk(projectDir, [
      ...ARCHIVE_ORDER,
      "--reason",
      "optional",
      "--reason",
      "required",
    ]);

    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE_REQUIRED);
  });
});

describe("gato new command: refused --reason", () => {
  it.each(["always", "", "Required", "required "])(
    "refuses the value %j",
    async (reason) => {
      await expectRefusal(
        projectDir,
        [...ARCHIVE_ORDER, "--reason", reason],
        `--reason "${reason}": use one of required, optional`,
      );
    },
  );

  it("refuses a wrong value after a right one", async () => {
    await expectRefusal(
      projectDir,
      [...ARCHIVE_ORDER, "--reason", "required", "--reason", "always"],
      '--reason "always": use one of required, optional',
    );
  });

  it("refuses --reason without a value", async () => {
    await expectNothingWritten(
      projectDir,
      [...ARCHIVE_ORDER, "--reason"],
      "Option --reason needs a value\n",
    );
  });

  it.each(["create", "update", "delete", "restore", "custom"])(
    "refuses --reason with --kind %s",
    async (kind) => {
      await expectRefusal(
        projectDir,
        [
          "command",
          "shop",
          "change-order",
          "--kind",
          kind,
          "--reason",
          "required",
        ],
        ONLY_FOR_ARCHIVE,
      );
    },
  );

  it("refuses --reason without --kind, because the default kind is create", async () => {
    await expectRefusal(
      projectDir,
      ["command", "shop", "create-order", "--reason", "optional"],
      ONLY_FOR_ARCHIVE,
    );
  });

  it.each(["required", "optional"])(
    "refuses --reason %s for a model without the column",
    async (reason) => {
      const dir = await makeArchiveProject({ prisma: ARCHIVABLE_ORDER_BLOCK });

      await expectRefusal(
        dir,
        [...ARCHIVE_ORDER, "--reason", reason],
        NO_REASON_COLUMN,
      );
    },
  );

  it.each([
    [
      "a required column",
      ORDER_WITH_REASON_BLOCK.replace(
        'String?   @map("archive_reason")',
        'String    @map("archive_reason")',
      ),
    ],
    [
      "a column of another type",
      ORDER_WITH_REASON_BLOCK.replace(
        'String?   @map("archive_reason")',
        'Json?     @map("archive_reason")',
      ),
    ],
  ])(
    "treats %s named archiveReason as missing, because defineArchive refuses it",
    async (_case, prisma) => {
      const dir = await makeArchiveProject({ prisma });
      await expectRefusal(
        dir,
        [...ARCHIVE_ORDER, "--reason", "required"],
        NO_REASON_COLUMN,
      );
      await runOk(dir, ARCHIVE_ORDER);

      expect(await read(dir, DEFINITION)).toBe(ORDER_ARCHIVE);
    },
  );

  it("names the missing archive columns first for a model without any", async () => {
    const dir = await makeArchiveProject({ prisma: ORDER_BLOCK });
    const outcome = await run(dir, [...ARCHIVE_ORDER, "--reason", "required"]);

    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr.split("\n")[1]).toBe(
      '- Model Order is not archivable; it needs archivedAt DateTime? @map("archived_at") @db.Timestamptz and archivedById String? @map("archived_by_id") @db.Uuid',
    );
  });

  it("refuses --reason when the restore command already wrote the definition", async () => {
    await runOk(projectDir, RESTORE_ORDER);

    await expectRefusal(
      projectDir,
      [...ARCHIVE_ORDER, "--reason", "required"],
      REASON_EXISTS,
    );
    await runOk(projectDir, ARCHIVE_ORDER);
    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE_OPTIONAL);
  });

  it.each([
    ["with the same reason", ["--reason", "required"]],
    ["with another reason", ["--reason", "optional"]],
    ["in a dry run", ["--reason", "optional", "--dry-run"]],
  ])("refuses --reason %s when the definition exists", async (_case, flags) => {
    const dir = await makeArchiveProject({
      prisma: ORDER_WITH_REASON_BLOCK,
      files: { [DEFINITION]: ORDER_ARCHIVE_REQUIRED },
    });

    await expectRefusal(dir, [...ARCHIVE_ORDER, ...flags], REASON_EXISTS);
  });
});
