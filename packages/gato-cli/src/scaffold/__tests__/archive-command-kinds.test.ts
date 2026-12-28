import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  createProject,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { generate } from "../../generate/index.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import {
  ARCHIVABLE_ORDER_BLOCK,
  ARCHIVABLE_ORDER_ITEM_BLOCK,
  ARCHIVE_ORDER_COMMAND,
  ARCHIVE_ORDER_COMMAND_WITH_PERMISSION,
  ARCHIVE_ORDER_ITEM_COMMAND,
  makeArchiveProject,
  ORDER_ARCHIVE,
  ORDER_BLOCK,
  ORDER_ITEM_ARCHIVE,
  RESTORE_ORDER_COMMAND,
  SHOP_MODULE,
  SHOP_MODULE_WITH_PERMISSION,
} from "./archive-project.js";
import {
  expectRefusal,
  read,
  run,
  runGenerate,
  runOk,
} from "./archive-runner.js";

const FEATURE = "src/features/shop";
const DEFINITION = `${FEATURE}/order-archive.ts`;
const COMMANDS = `${FEATURE}/services/commands`;
const ARCHIVE_COMMAND = `${COMMANDS}/archive-order-command.ts`;
const RESTORE_COMMAND = `${COMMANDS}/restore-order-command.ts`;
const EVENTS = `${FEATURE}/events.ts`;
const MODULE = `${FEATURE}/module.ts`;
const CATALOG = `${FEATURE}/extension-points.json`;
const ARCHIVE_ORDER = ["command", "shop", "archive-order", "--kind", "archive"];
const RESTORE_ORDER = ["command", "shop", "restore-order", "--kind", "restore"];
const ORGANIZATION_ID =
  'organizationId String @map("organization_id") @db.Uuid';
const ARCHIVED_AT = 'archivedAt DateTime? @map("archived_at") @db.Timestamptz';
const ARCHIVED_BY = 'archivedById String? @map("archived_by_id") @db.Uuid';

const EVENTS_AFTER_ARCHIVE = `import { archiveEvent } from "@/shared/lib/archive/archive.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "shop.order-archived": archiveEvent,
});
`;

const EVENTS_AFTER_BOTH = `import { archiveEvent } from "@/shared/lib/archive/archive.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "shop.order-archived": archiveEvent,
  "shop.order-restored": archiveEvent,
});
`;

const EVENTS_AFTER_CREATE_AND_BOTH = `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";
import { archiveEvent } from "@/shared/lib/archive/archive.schemas";

export const events = defineEvents({
  "shop.order-created": z.object({ orderId: z.string() }),
  "shop.order-archived": archiveEvent,
  "shop.order-restored": archiveEvent,
});
`;

const EVENTS_AFTER_ARCHIVE_AND_CREATE = `import { archiveEvent } from "@/shared/lib/archive/archive.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";
import { z } from "zod";

export const events = defineEvents({
  "shop.order-archived": archiveEvent,
  "shop.order-created": z.object({ orderId: z.string() }),
});
`;

const CATALOG_AFTER_BOTH = `{
  "stability": "experimental",
  "description": "Shop",
  "events": {
    "shop.order-archived": {
      "stability": "experimental",
      "description": "Order archived"
    },
    "shop.order-restored": {
      "stability": "experimental",
      "description": "Order restored"
    }
  },
  "commands": {
    "shop.archive-order": {
      "stability": "experimental",
      "description": "Archive order"
    },
    "shop.restore-order": {
      "stability": "experimental",
      "description": "Restore order"
    }
  }
}
`;

const MESSAGES_AFTER_BOTH = `{
  "nav": "Shop",
  "errors": {
    "archive-order-failed": "Could not archive order",
    "restore-order-failed": "Could not restore order"
  }
}
`;

let projectDir: string;

beforeEach(async () => {
  runGenerate.mockClear();
  projectDir = await makeArchiveProject();
});

afterAll(async () => {
  await removeTempDirs();
});

describe("gato new command --kind archive", () => {
  it("writes the exact command of the guide", async () => {
    await runOk(projectDir, ARCHIVE_ORDER);

    expect(await read(projectDir, ARCHIVE_COMMAND)).toBe(ARCHIVE_ORDER_COMMAND);
  });

  it("writes the exact definition file, without a reason for a model without the column", async () => {
    await runOk(projectDir, ARCHIVE_ORDER);

    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE);
  });

  it("declares the event with the shared schema, which carries no reason", async () => {
    await runOk(projectDir, ARCHIVE_ORDER);

    expect(await read(projectDir, EVENTS)).toBe(EVENTS_AFTER_ARCHIVE);
  });

  it("registers the command in module.ts and runs gato generate once", async () => {
    await runOk(projectDir, ARCHIVE_ORDER);

    expect(await read(projectDir, MODULE)).toBe(
      SHOP_MODULE.replace("commands: []", 'commands: ["shop.archive-order"]'),
    );
    expect(runGenerate).toHaveBeenCalledTimes(1);
    expect(runGenerate).toHaveBeenCalledWith(projectDir);
  });

  it("reports the files it created and updated, and writes no input schema", async () => {
    const report = await runOk(projectDir, ARCHIVE_ORDER);

    expect([...report.created].sort()).toEqual([
      EVENTS,
      DEFINITION,
      ARCHIVE_COMMAND,
    ]);
    expect([...report.updated].sort()).toEqual([
      CATALOG,
      `${FEATURE}/i18n/en.json`,
      `${FEATURE}/i18n/pl.json`,
      MODULE,
    ]);
  });

  it("hints at an isolation and a unit test", async () => {
    const report = await runOk(projectDir, ARCHIVE_ORDER);

    expect(report.tests).toEqual([
      {
        kind: "isolation",
        path: "src/features/shop/services/__tests__/shop-isolation.integration.test.ts",
        subjects: ["archiveOrderCommand"],
      },
      {
        kind: "unit",
        path: "src/features/shop/services/commands/__tests__/archive-order-command.test.ts",
        subjects: ["archiveOrderCommand"],
      },
    ]);
  });

  it("ends the next steps with verify and does not ask for more fields in the event", async () => {
    const report = await runOk(projectDir, ARCHIVE_ORDER);

    expect(report.nextSteps.at(-1)).toBe("npm run verify");
    expect(report.nextSteps.join("\n")).not.toContain("Add the fields");
    expect(report.nextSteps.join("\n")).not.toContain("declare an event");
  });

  it("takes the options in any order", async () => {
    await runOk(projectDir, [
      "command",
      "--model",
      "Order",
      "--kind",
      "archive",
      "shop",
      "archive-order",
    ]);

    expect(await read(projectDir, ARCHIVE_COMMAND)).toBe(ARCHIVE_ORDER_COMMAND);
    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE);
  });

  it("accepts a model with a required column, because it creates no record", async () => {
    const dir = await makeArchiveProject({
      prisma: ARCHIVABLE_ORDER_BLOCK.replace(
        "  createdAt ",
        "  title          String\n  createdAt ",
      ),
    });
    await runOk(dir, ARCHIVE_ORDER);
    await runOk(dir, RESTORE_ORDER);

    expect(await read(dir, ARCHIVE_COMMAND)).toBe(ARCHIVE_ORDER_COMMAND);
    expect(await read(dir, RESTORE_COMMAND)).toBe(RESTORE_ORDER_COMMAND);
  });

  it("adds a declared permission to both commands", async () => {
    const dir = await makeArchiveProject({
      moduleSource: SHOP_MODULE_WITH_PERMISSION,
    });
    await runOk(dir, [...ARCHIVE_ORDER, "--permission", "shop.archive"]);
    await runOk(dir, [...RESTORE_ORDER, "--permission", "shop.archive"]);

    expect(await read(dir, ARCHIVE_COMMAND)).toBe(
      ARCHIVE_ORDER_COMMAND_WITH_PERMISSION,
    );
    expect(await read(dir, RESTORE_COMMAND)).toBe(
      RESTORE_ORDER_COMMAND.replace(
        '  access: "module",\n',
        '  access: "module",\n  permission: "shop.archive",\n',
      ),
    );
    expect(await read(dir, MODULE)).toBe(
      SHOP_MODULE_WITH_PERMISSION.replace(
        "commands: []",
        'commands: ["shop.archive-order", "shop.restore-order"]',
      ),
    );
  });

  it("uses the event name of --event everywhere and keeps the shared schema", async () => {
    await runOk(projectDir, [...ARCHIVE_ORDER, "--event", "shop.put-away"]);

    expect(await read(projectDir, ARCHIVE_COMMAND)).toBe(
      ARCHIVE_ORDER_COMMAND.replaceAll("shop.order-archived", "shop.put-away"),
    );
    expect(await read(projectDir, EVENTS)).toBe(
      EVENTS_AFTER_ARCHIVE.replace("shop.order-archived", "shop.put-away"),
    );
  });
});

describe("gato new command --kind archive for a model of two words", () => {
  it("names the definition, its key, the command and the event after both words", async () => {
    const dir = await makeArchiveProject({
      prisma: `${ARCHIVABLE_ORDER_BLOCK}\n${ARCHIVABLE_ORDER_ITEM_BLOCK}`,
    });
    const report = await runOk(dir, [
      "command",
      "shop",
      "archive-order-item",
      "--kind",
      "archive",
      "--model",
      "OrderItem",
    ]);

    expect(report.created).toContain(`${FEATURE}/order-item-archive.ts`);
    expect(report.created).not.toContain(DEFINITION);
    expect(await read(dir, `${FEATURE}/order-item-archive.ts`)).toBe(
      ORDER_ITEM_ARCHIVE,
    );
    expect(await read(dir, `${COMMANDS}/archive-order-item-command.ts`)).toBe(
      ARCHIVE_ORDER_ITEM_COMMAND,
    );
    expect(JSON.parse(await read(dir, CATALOG)).events).toEqual({
      "shop.order-item-archived": {
        stability: "experimental",
        description: "Order item archived",
      },
    });
  });
});

describe("gato new command --kind archive for the main model of a feature", () => {
  it("shortens the event names like the other kinds do", async () => {
    const dir = await makeArchiveProject({ feature: "orders" });
    await runOk(dir, ["command", "orders", "archive", "--kind", "archive"]);
    await runOk(dir, ["command", "orders", "restore", "--kind", "restore"]);

    expect(await read(dir, "src/features/orders/order-archive.ts")).toBe(
      ORDER_ARCHIVE.replace("shop.order", "orders.order"),
    );
    expect(await read(dir, "src/features/orders/events.ts")).toBe(
      EVENTS_AFTER_BOTH.replace(
        "shop.order-archived",
        "orders.archived",
      ).replace("shop.order-restored", "orders.restored"),
    );
    expect(
      JSON.parse(await read(dir, "src/features/orders/extension-points.json"))
        .events,
    ).toEqual({
      "orders.archived": {
        stability: "experimental",
        description: "Order archived",
      },
      "orders.restored": {
        stability: "experimental",
        description: "Order restored",
      },
    });
  });
});

describe("gato new command --kind restore", () => {
  it("after an archive command writes the restore command and leaves the definition out of the report", async () => {
    await runOk(projectDir, ARCHIVE_ORDER);
    const report = await runOk(projectDir, RESTORE_ORDER);

    expect(await read(projectDir, RESTORE_COMMAND)).toBe(RESTORE_ORDER_COMMAND);
    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE);
    expect(report.created).toEqual([RESTORE_COMMAND]);
    expect(report.updated).not.toContain(DEFINITION);
  });

  it("adds its event, catalogue entries and key after those of the archive command", async () => {
    await runOk(projectDir, ARCHIVE_ORDER);
    await runOk(projectDir, RESTORE_ORDER);

    expect(await read(projectDir, EVENTS)).toBe(EVENTS_AFTER_BOTH);
    expect(await read(projectDir, CATALOG)).toBe(CATALOG_AFTER_BOTH);
    expect(await read(projectDir, MODULE)).toBe(
      SHOP_MODULE.replace(
        "commands: []",
        'commands: ["shop.archive-order", "shop.restore-order"]',
      ),
    );
  });

  it("before the archive command writes the definition, and the archive command keeps it", async () => {
    const first = await runOk(projectDir, RESTORE_ORDER);
    expect(first.created).toContain(DEFINITION);
    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE);

    const second = await runOk(projectDir, ARCHIVE_ORDER);
    expect(second.created).toEqual([ARCHIVE_COMMAND]);
    expect(await read(projectDir, DEFINITION)).toBe(ORDER_ARCHIVE);
    expect(await read(projectDir, ARCHIVE_COMMAND)).toBe(ARCHIVE_ORDER_COMMAND);
    expect(await read(projectDir, RESTORE_COMMAND)).toBe(RESTORE_ORDER_COMMAND);
  });

  it.each([
    ["archive", ARCHIVE_ORDER],
    ["restore", RESTORE_ORDER],
  ])(
    "keeps a definition edited by hand byte for byte with --kind %s",
    async (_kind, argv) => {
      const edited = `${ORDER_ARCHIVE.replace("shop.order", "shop.sales-order")}\nexport const ARCHIVE_DAYS = 30;\n`;
      const dir = await makeArchiveProject({ files: { [DEFINITION]: edited } });
      const report = await runOk(dir, argv);

      expect(await read(dir, DEFINITION)).toBe(edited);
      expect([...report.created, ...report.updated]).not.toContain(DEFINITION);
    },
  );
});

describe("gato new command: the events file with archive events and other events", () => {
  it("imports the shared schema once next to zod", async () => {
    await runOk(projectDir, ["command", "shop", "create-order"]);
    await runOk(projectDir, ARCHIVE_ORDER);
    await runOk(projectDir, RESTORE_ORDER);

    expect(await read(projectDir, EVENTS)).toBe(EVENTS_AFTER_CREATE_AND_BOTH);
  });

  it("gets the zod import when a create command comes after the archive command", async () => {
    await runOk(projectDir, ARCHIVE_ORDER);
    await runOk(projectDir, ["command", "shop", "create-order"]);

    expect(await read(projectDir, EVENTS)).toBe(
      EVENTS_AFTER_ARCHIVE_AND_CREATE,
    );
  });
});

describe("gato new command --kind archive and restore: messages", () => {
  it("adds only the failure texts to every locale of the project, because the other codes are of core", async () => {
    const dir = await makeArchiveProject({ locales: ["de", "en", "pl"] });
    await runOk(dir, ARCHIVE_ORDER);
    await runOk(dir, RESTORE_ORDER);

    expect(await read(dir, `${FEATURE}/i18n/de.json`)).toBe(
      MESSAGES_AFTER_BOTH,
    );
    expect(await read(dir, `${FEATURE}/i18n/en.json`)).toBe(
      MESSAGES_AFTER_BOTH,
    );
    expect(await read(dir, `${FEATURE}/i18n/pl.json`)).toBe(
      MESSAGES_AFTER_BOTH,
    );
  });

  it("lists the text of every locale except English for translation", async () => {
    const dir = await makeArchiveProject({ locales: ["de", "en", "pl"] });
    const archive = await runOk(dir, ARCHIVE_ORDER);
    const restore = await runOk(dir, RESTORE_ORDER);

    expect(archive.toTranslate).toEqual([
      {
        path: `${FEATURE}/i18n/de.json`,
        keys: ["errors.archive-order-failed"],
      },
      {
        path: `${FEATURE}/i18n/pl.json`,
        keys: ["errors.archive-order-failed"],
      },
    ]);
    expect(restore.toTranslate).toEqual([
      {
        path: `${FEATURE}/i18n/de.json`,
        keys: ["errors.restore-order-failed"],
      },
      {
        path: `${FEATURE}/i18n/pl.json`,
        keys: ["errors.restore-order-failed"],
      },
    ]);
  });

  it("writes no Polish or English file into a project with German only", async () => {
    const dir = await makeArchiveProject({ locales: ["de"] });
    const report = await runOk(dir, ARCHIVE_ORDER);

    expect([...report.created, ...report.updated].sort()).toEqual([
      EVENTS,
      CATALOG,
      `${FEATURE}/i18n/de.json`,
      MODULE,
      DEFINITION,
      ARCHIVE_COMMAND,
    ]);
  });
});

describe("gato new command --kind archive and restore: --dry-run", () => {
  it.each([
    ["archive", ARCHIVE_ORDER, ARCHIVE_COMMAND],
    ["restore", RESTORE_ORDER, RESTORE_COMMAND],
  ])(
    "%s lists every file, also the definition, and writes nothing",
    async (_kind, argv, command) => {
      const before = await snapshotDir(projectDir, []);
      const outcome = await run(projectDir, [...argv, "--dry-run"]);

      expect(outcome).toMatchObject({ exitCode: 0, stderr: "" });
      const lines = outcome.stdout.split("\n");
      expect(lines.filter((line) => line.startsWith("would ")).sort()).toEqual([
        `would create ${EVENTS}`,
        `would create ${DEFINITION}`,
        `would create ${command}`,
        `would update ${CATALOG}`,
        `would update ${FEATURE}/i18n/en.json`,
        `would update ${FEATURE}/i18n/pl.json`,
        `would update ${MODULE}`,
      ]);
      expect(await snapshotDir(projectDir, [])).toEqual(before);
      expect(runGenerate).not.toHaveBeenCalled();
    },
  );
});

describe("gato new command --kind archive and restore: refusals", () => {
  it.each([
    ["no archive column", ORDER_BLOCK, `${ARCHIVED_AT} and ${ARCHIVED_BY}`],
    [
      "archivedAt only",
      ARCHIVABLE_ORDER_BLOCK.replace(/ {2}archivedById .*\n/, ""),
      ARCHIVED_BY,
    ],
    [
      "archivedById only",
      ARCHIVABLE_ORDER_BLOCK.replace(/ {2}archivedAt .*\n/, ""),
      ARCHIVED_AT,
    ],
    [
      "a required archivedAt",
      ARCHIVABLE_ORDER_BLOCK.replace("DateTime? @map", "DateTime @map"),
      ARCHIVED_AT,
    ],
    [
      "archivedAt as text",
      ARCHIVABLE_ORDER_BLOCK.replace(
        'DateTime? @map("archived_at") @db.Timestamptz',
        'String? @map("archived_at")',
      ),
      ARCHIVED_AT,
    ],
    [
      "a required archivedById",
      ARCHIVABLE_ORDER_BLOCK.replace(
        "archivedById   String?",
        "archivedById   String",
      ),
      ARCHIVED_BY,
    ],
    [
      "archivedById as a number",
      ARCHIVABLE_ORDER_BLOCK.replace(
        "archivedById   String?",
        "archivedById   Int?",
      ),
      ARCHIVED_BY,
    ],
    [
      "an organization that can be empty",
      ARCHIVABLE_ORDER_BLOCK.replace(
        "organizationId String ",
        "organizationId String?",
      ),
      ORGANIZATION_ID,
    ],
    [
      "an organization as a number",
      ARCHIVABLE_ORDER_BLOCK.replace(
        "organizationId String",
        "organizationId Int",
      ),
      ORGANIZATION_ID,
    ],
    [
      "no organization",
      ARCHIVABLE_ORDER_BLOCK.replace(/ {2}organizationId .*\n/, ""),
      ORGANIZATION_ID,
    ],
    [
      "no organization and no archive column",
      ORDER_BLOCK.replace(/ {2}organizationId .*\n/, ""),
      `${ORGANIZATION_ID} and ${ARCHIVED_AT} and ${ARCHIVED_BY}`,
    ],
    [
      "the columns in a comment",
      ARCHIVABLE_ORDER_BLOCK.replace(
        "  archivedAt ",
        "  // archivedAt ",
      ).replace("  archivedById ", "  // archivedById "),
      `${ARCHIVED_AT} and ${ARCHIVED_BY}`,
    ],
    [
      "the columns on another model of the file",
      `${ORDER_BLOCK}\n${ARCHIVABLE_ORDER_ITEM_BLOCK}`,
      `${ARCHIVED_AT} and ${ARCHIVED_BY}`,
    ],
  ])(
    "refuses a model with %s and gives the full column lines",
    async (_case, prisma, columns) => {
      const dir = await makeArchiveProject({ prisma });
      const problem = `Model Order is not archivable; it needs ${columns}`;

      await expectRefusal(dir, [...ARCHIVE_ORDER, "--model", "Order"], problem);
      await expectRefusal(dir, [...RESTORE_ORDER, "--model", "Order"], problem);
    },
  );

  it("finds the columns wherever they stand in the model", async () => {
    const dir = await makeArchiveProject({
      prisma: ORDER_BLOCK.replace(
        "model Order {\n",
        'model Order {\n  archivedById String? @map("archived_by_id") @db.Uuid\n  archivedAt DateTime? @map("archived_at") @db.Timestamptz\n',
      ),
    });
    await runOk(dir, ARCHIVE_ORDER);

    expect(await read(dir, DEFINITION)).toBe(ORDER_ARCHIVE);
  });

  it("asks for --model when the feature has several models", async () => {
    const dir = await makeArchiveProject({
      prisma: `${ARCHIVABLE_ORDER_BLOCK}\n${ARCHIVABLE_ORDER_ITEM_BLOCK}`,
    });

    await expectRefusal(
      dir,
      ARCHIVE_ORDER,
      "Feature shop has several models (Order, OrderItem); pass --model <Name>",
    );
  });

  it("refuses a feature without a model", async () => {
    const dir = await makeArchiveProject({ prisma: null });

    await expectRefusal(
      dir,
      ARCHIVE_ORDER,
      "Feature shop has no model; run: npx gato new model shop <Name>, or use --kind custom",
    );
  });

  it("refuses a permission that module.ts does not declare", async () => {
    await expectRefusal(
      projectDir,
      [...ARCHIVE_ORDER, "--permission", "shop.archive"],
      "Permission shop.archive is not declared in src/features/shop/module.ts",
    );
  });

  it("refuses the event of another feature", async () => {
    await expectRefusal(
      projectDir,
      [...ARCHIVE_ORDER, "--event", "billing.archived"],
      'Event "billing.archived" must start with "shop."',
    );
  });

  it("refuses the same command twice and leaves everything as it was", async () => {
    await runOk(projectDir, ARCHIVE_ORDER);

    await expectRefusal(
      projectDir,
      ARCHIVE_ORDER,
      "Event shop.order-archived is already declared in src/features/shop/events.ts; pass --event <name>",
    );
    await expectRefusal(
      projectDir,
      [...ARCHIVE_ORDER, "--event", "shop.put-away"],
      `File exists: ${ARCHIVE_COMMAND}`,
    );
  });
});

describe("gato new with archive and the real gato generate", () => {
  it("leaves nothing to change for a second generate", async () => {
    const dir = await createProject("shop-app", []);
    const steps = [
      ["feature", "shop"],
      ["model", "shop", "Order", "--archivable", "--archive-reason"],
      ["command", "shop", "delete-order", "--kind", "delete"],
      [...ARCHIVE_ORDER, "--reason", "required"],
      RESTORE_ORDER,
    ];
    for (const argv of steps) {
      const outcome = await runNew({
        argv,
        projectDir: dir,
        kinds: SCAFFOLD_KINDS,
        runGenerate: async (target) => {
          await generate(target);
        },
      });
      expect(outcome).toMatchObject({ exitCode: 0, stderr: "" });
    }

    expect((await generate(dir)).changed).toEqual([]);
  }, 60_000);
});
