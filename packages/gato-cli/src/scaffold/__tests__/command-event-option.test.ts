import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import { FIXTURE_STATE, writeProjectFile } from "./fixture-project.js";

const FEATURE = "src/features/invoices";
const EVENTS_PATH = `${FEATURE}/events.ts`;
const CATALOG_PATH = `${FEATURE}/extension-points.json`;

const INVOICES_PRISMA = `model Invoice {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@map("invoices")
}

model LineItem {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@map("line_items")
}
`;

const CREATED_EVENT = `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({ invoiceId: z.string() }),
});
`;

let projectDir: string;
const runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});

async function makeInvoicesProject(events: string | null): Promise<string> {
  const dir = await makeTempDir("gato-events-");
  const state = {
    ...FIXTURE_STATE,
    projectModules: {
      invoices: {
        manifest: {
          name: "invoices",
          version: "0.1.0",
          description: "Invoices",
          requires: [],
          files: [`${FEATURE}/**`, "prisma/schema/invoices.prisma"],
          schemaRelations: [
            { model: "Organization", field: "invoices Invoice[]" },
            { model: "Organization", field: "lineItems LineItem[]" },
          ],
        },
      },
    },
  };
  await writeProjectFile(dir, ".gato/state.json", JSON.stringify(state));
  await writeProjectFile(
    dir,
    `${FEATURE}/module.ts`,
    `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  nav: [],
  routePrefixes: ["/invoices"],
  commands: [],
});
`,
  );
  await writeProjectFile(dir, `${FEATURE}/i18n/en.json`, "{}\n");
  await writeProjectFile(dir, `${FEATURE}/i18n/pl.json`, "{}\n");
  await writeProjectFile(
    dir,
    CATALOG_PATH,
    '{ "stability": "experimental", "description": "Invoices" }\n',
  );
  await writeProjectFile(
    dir,
    "prisma/schema/organizations.prisma",
    "model Organization {\n  id String @id @default(uuid(7)) @db.Uuid\n}\n",
  );
  await writeProjectFile(dir, "prisma/schema/invoices.prisma", INVOICES_PRISMA);
  if (events !== null) {
    await writeProjectFile(dir, EVENTS_PATH, events);
  }
  return dir;
}

beforeEach(async () => {
  projectDir = await makeInvoicesProject(null);
  runGenerate.mockClear();
});

afterAll(async () => {
  await removeTempDirs();
});

function run(name: string, options: string[], dir = projectDir) {
  return runNew({
    argv: ["command", "invoices", name, ...options],
    projectDir: dir,
    kinds: SCAFFOLD_KINDS,
    runGenerate,
  });
}

function read(path: string, dir = projectDir): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

function readCommand(name: string, dir = projectDir): Promise<string> {
  return read(`${FEATURE}/services/commands/${name}-command.ts`, dir);
}

async function catalogEvents(): Promise<unknown> {
  return JSON.parse(await read(CATALOG_PATH)).events;
}

async function expectRefusal(
  name: string,
  options: string[],
  message: string,
  dir = projectDir,
): Promise<void> {
  const before = await snapshotDir(dir, []);
  const outcome = await run(name, options, dir);
  expect(outcome.exitCode).toBe(1);
  expect(outcome.stderr).toBe(`Nothing was written:\n- ${message}\n`);
  expect(await snapshotDir(dir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
}

describe("gato new command: the event of a create command", () => {
  const CREATE = ["--kind", "create", "--model", "Invoice"];

  it("is declared by the command and emitted on the line after the create", async () => {
    const outcome = await run("create-invoice", CREATE);

    expect(outcome.stderr).toBe("");
    expect(outcome.exitCode).toBe(0);
    const source = await readCommand("create-invoice");
    expect(source).toContain('  events: ["invoices.created"],\n');
    expect(source).toContain(
      "  run: async (_input, context, emit): Promise<CreateInvoiceResult> => {\n",
    );
    expect(source).toContain(`    const created = await prisma.invoice.create({
      data: { organizationId: context.organizationId },
      select: { id: true },
    });
    emit("invoices.created", { invoiceId: created.id });
`);
  });

  it("gets a schema in a new events.ts and an experimental catalogue entry", async () => {
    await run("create-invoice", CREATE);

    expect(await read(EVENTS_PATH)).toBe(CREATED_EVENT);
    expect(await catalogEvents()).toEqual({
      "invoices.created": {
        stability: "experimental",
        description: "Invoice created",
      },
    });
  });

  it("can be renamed with --event", async () => {
    const outcome = await run("create-invoice", [
      ...CREATE,
      "--event",
      "invoices.draft-started",
    ]);

    expect(outcome.exitCode).toBe(0);
    const source = await readCommand("create-invoice");
    expect(source).toContain('  events: ["invoices.draft-started"],\n');
    expect(source).toContain(
      '    emit("invoices.draft-started", { invoiceId: created.id });\n',
    );
    expect(await read(EVENTS_PATH)).toContain(
      '  "invoices.draft-started": z.object({ invoiceId: z.string() }),\n',
    );
    expect(await read(EVENTS_PATH)).not.toContain("invoices.created");
  });

  it("is written nowhere in a dry run", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run("create-invoice", [...CREATE, "--dry-run"]);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain(`would create ${EVENTS_PATH}\n`);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });
});

describe("gato new command: the events of update and delete commands", () => {
  it("an update of a second model names the model and emits after the not-found check", async () => {
    await run("create-invoice", ["--kind", "create", "--model", "Invoice"]);
    const outcome = await run("update-line-item", [
      "--kind",
      "update",
      "--model",
      "LineItem",
    ]);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain(`updated ${EVENTS_PATH}\n`);
    expect(outcome.stdout).toContain(
      "Add the fields a subscriber needs to invoices.line-item-updated in src/features/invoices/events.ts\n",
    );
    const source = await readCommand("update-line-item");
    expect(source).toContain('  events: ["invoices.line-item-updated"],\n');
    expect(source)
      .toContain(`      return failure("invoices.update-line-item-not-found");
    }
    emit("invoices.line-item-updated", { lineItemId: id });
    return { success: true, data: { id } };
`);
    expect(await read(EVENTS_PATH)).toBe(`import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({ invoiceId: z.string() }),
  "invoices.line-item-updated": z.object({ lineItemId: z.string() }),
});
`);
    expect(await catalogEvents()).toEqual({
      "invoices.created": {
        stability: "experimental",
        description: "Invoice created",
      },
      "invoices.line-item-updated": {
        stability: "experimental",
        description: "Line item updated",
      },
    });
  });

  it("a delete emits after the not-found check", async () => {
    const outcome = await run("delete-invoice", [
      "--kind",
      "delete",
      "--model",
      "Invoice",
    ]);

    expect(outcome.exitCode).toBe(0);
    const source = await readCommand("delete-invoice");
    expect(source).toContain('  events: ["invoices.deleted"],\n');
    expect(source)
      .toContain(`      return failure("invoices.delete-invoice-not-found");
    }
    emit("invoices.deleted", { invoiceId: id });
    return { success: true, data: null };
`);
  });
});

describe("gato new command: the event of a custom command", () => {
  it("does not exist by default, and events.ts stays as it was", async () => {
    const dir = await makeInvoicesProject(CREATED_EVENT);
    const outcome = await run("remind-client", ["--kind", "custom"], dir);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).not.toContain("Add the fields a subscriber needs");
    const source = await readCommand("remind-client", dir);
    expect(source).not.toContain("events");
    expect(source).not.toContain("emit");
    expect(await read(EVENTS_PATH, dir)).toBe(CREATED_EVENT);
    expect(JSON.parse(await read(CATALOG_PATH, dir))).not.toHaveProperty(
      "events",
    );
  });

  it("does not create events.ts by default", async () => {
    await run("remind-client", ["--kind", "custom"]);

    expect(existsSync(join(projectDir, EVENTS_PATH))).toBe(false);
  });

  it("is declared with an empty payload and emitted before the return when named", async () => {
    const outcome = await run("remind-client", [
      "--kind",
      "custom",
      "--event",
      "invoices.reminder-sent",
    ]);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain(
      "Add the fields a subscriber needs to invoices.reminder-sent in src/features/invoices/events.ts\n",
    );
    const source = await readCommand("remind-client");
    expect(source).toContain('  events: ["invoices.reminder-sent"],\n');
    expect(source).toContain(
      '    emit("invoices.reminder-sent", {});\n    return { success: true, data: null };\n',
    );
    expect(await read(EVENTS_PATH)).toContain(
      '  "invoices.reminder-sent": z.object({}),\n',
    );
    expect(await catalogEvents()).toEqual({
      "invoices.reminder-sent": {
        stability: "experimental",
        description: "Reminder sent",
      },
    });
  });
});

describe("gato new command: the report and the catalogue of a custom command", () => {
  it("describes a one-word event with that word", async () => {
    const outcome = await run("archive-invoices", [
      "--kind",
      "custom",
      "--event",
      "invoices.archived",
    ]);

    expect(outcome.exitCode).toBe(0);
    expect(await catalogEvents()).toEqual({
      "invoices.archived": {
        stability: "experimental",
        description: "Archived",
      },
    });
  });

  it("without an event tells how to declare one before the verify step", async () => {
    const outcome = await run("approve", ["--kind", "custom", "--json"]);

    expect(outcome.exitCode).toBe(0);
    expect(JSON.parse(outcome.stdout).nextSteps).toEqual([
      "If the command writes data, declare an event in src/features/invoices/events.ts, list it in the command's events and call emit after the write. Without an event npm run verify fails.",
      "npm run verify",
    ]);
  });

  it("prints the advice under Next steps", async () => {
    const outcome = await run("approve", ["--kind", "custom"]);

    expect(outcome.exitCode).toBe(0);
    const advice =
      "If the command writes data, declare an event in src/features/invoices/events.ts, list it in the command's events and call emit after the write. Without an event npm run verify fails.";
    expect(outcome.stdout.split(advice)).toHaveLength(2);
    expect(outcome.stdout.indexOf(advice)).toBeGreaterThan(
      outcome.stdout.indexOf("Next steps:"),
    );
  });

  it("with an event does not give the advice", async () => {
    const outcome = await run("approve", [
      "--kind",
      "custom",
      "--event",
      "invoices.approved",
      "--json",
    ]);

    expect(outcome.exitCode).toBe(0);
    expect(JSON.parse(outcome.stdout).nextSteps).toEqual([
      "Add the fields a subscriber needs to invoices.approved in src/features/invoices/events.ts",
      "npm run verify",
    ]);
  });

  it.each([
    ["create", "create-invoice"],
    ["update", "update-invoice"],
    ["delete", "delete-invoice"],
  ])("a command of kind %s does not get the advice", async (kind, name) => {
    const outcome = await run(name, ["--kind", kind, "--model", "Invoice"]);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain("npm run verify");
    expect(outcome.stdout).not.toContain("If the command writes data");
  });
});

describe("gato new command: the length of an event description", () => {
  async function describedAs(event: string): Promise<string> {
    const outcome = await run("remind-client", [
      "--kind",
      "custom",
      "--event",
      event,
    ]);
    expect(outcome.stderr).toBe("");
    expect(outcome.exitCode).toBe(0);
    const events = (await catalogEvents()) as Record<
      string,
      { description: string }
    >;
    expect(Object.keys(events)).toEqual([event]);
    return events[event].description;
  }

  it("keeps a description of 160 characters", async () => {
    expect(await describedAs(`invoices.${"a".repeat(160)}`)).toBe(
      `A${"a".repeat(159)}`,
    );
  });

  it.each([
    [
      "one word of 161 characters",
      `invoices.${"a".repeat(161)}`,
      `A${"a".repeat(156)}...`,
    ],
    [
      "a word that ends at the limit",
      `invoices.${"a".repeat(159)}-sent`,
      `A${"a".repeat(156)}...`,
    ],
    [
      "many words, cut after a whole word",
      `invoices.${"reminder-".repeat(30)}sent`,
      `Reminder${" reminder".repeat(16)}...`,
    ],
  ])("shortens a longer description: %s", async (_case, event, expected) => {
    expect(await describedAs(event)).toBe(expected);
  });
});

describe("gato new command: refused events", () => {
  it.each([
    ["billing.created", 'must start with "invoices."'],
    ["invoicescreated", 'must start with "invoices."'],
    ["invoices-old.created", 'must start with "invoices."'],
    ["invoices.Created", 'must be kebab case after "invoices."'],
    ["invoices.", 'must be kebab case after "invoices."'],
    ["invoices.reminder_sent", 'must be kebab case after "invoices."'],
    ["invoices.reminder--sent", 'must be kebab case after "invoices."'],
    ["invoices.reminder.sent", 'must be kebab case after "invoices."'],
    ['invoices.sent"', 'must be kebab case after "invoices."'],
  ])("%s %s", async (event, rule) => {
    await expectRefusal(
      "remind-client",
      ["--kind", "custom", "--event", event],
      `Event "${event}" ${rule}`,
    );
  });

  it("an event that events.ts already declares, by default or with --event", async () => {
    const dir = await makeInvoicesProject(CREATED_EVENT);
    const message =
      "Event invoices.created is already declared in src/features/invoices/events.ts; pass --event <name>";

    await expectRefusal(
      "import-invoice",
      ["--kind", "create", "--model", "Invoice"],
      message,
      dir,
    );
    await expectRefusal(
      "remind-client",
      ["--kind", "custom", "--event", "invoices.created"],
      message,
      dir,
    );
  });

  it("an events.ts whose map cannot be read", async () => {
    const dir = await makeInvoicesProject(
      "export const events = buildEvents();\n",
    );

    await expectRefusal(
      "create-invoice",
      ["--kind", "create", "--model", "Invoice"],
      "Cannot edit events in src/features/invoices/events.ts; add invoices.created by hand",
      dir,
    );
  });
});
