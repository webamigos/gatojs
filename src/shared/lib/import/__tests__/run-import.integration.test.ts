import { inspect } from "node:util";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

import { trackAudit } from "@/shared/lib/audit";
import { codedError } from "@/shared/lib/commands/command-errors";
import { emitEvent } from "@/shared/lib/events";
import {
  enqueueJob,
  isInJobScope,
  type OrganizationJobContext,
} from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import { sendEmail } from "@/shared/lib/mail";
import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { currentOrganizationScope } from "@/shared/lib/tenant-scope";
import { createUser, resetDatabase } from "@/test/integration/database";
import { rowsOfOrganization } from "@/test/integration/organization-rows";
import { defineImport, defineImportStep } from "../define-import";
import { currentImport } from "../import-scope";
import { runImport } from "../run-import";
import {
  audited,
  auditProbe,
  delivered,
  enqueued,
  recordInTheRealRegistry,
  resetRegistryProbe,
} from "./import-registry.fixture";
import {
  ORG_A,
  ORG_B,
  SAME_TITLE_IN_ROW_2,
  seedImportWorld,
  setupRow,
  setupTitlesOf,
  setupsImport,
  setupsOf,
  setupsStep,
  THREE_ROWS,
  type ImportWorld,
} from "./import-world.fixture";

type StepWrite = Parameters<
  typeof defineImportStep<typeof setupRow>
>[0]["write"];
type StepTransaction = Parameters<StepWrite>[0];
type StepContext = Parameters<StepWrite>[2];

const MAIL = {
  to: "customer@example.com",
  subject: "Imported",
  trustedHtml: "<p>Imported</p>",
  delivery: "direct" as const,
};

let world: ImportWorld;
let mail: MailCapture;
let rowsOfB: Awaited<ReturnType<typeof rowsOfOrganization>>;

const pause = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

function intoA(rows: Record<string, readonly unknown[]>) {
  return { organizationId: ORG_A, actorUserId: world.anna, rows };
}

function stepThat(write: StepWrite) {
  return defineImport({
    key: "old-app",
    steps: [defineImportStep({ name: "setups", row: setupRow, write })],
  });
}

function savedThen(
  work: (ctx: StepContext, tx: StepTransaction) => Promise<unknown>,
) {
  return stepThat(async (tx, row, ctx) => {
    const result = await setupsStep.write(tx, row, ctx);
    await work(ctx, tx);
    return result;
  });
}

function cancelInvitation(organizationId = ORG_A) {
  return emitEvent(
    { organizationId, actorUserId: null },
    "users.invitation-canceled",
    { invitationId: "invitation-1" },
  );
}

function auditOf(action: string) {
  return trackAudit({
    organizationId: ORG_A,
    actorUserId: world.anna,
    action,
    entityType: "setup",
  });
}

function audit() {
  return trackAudit({
    organizationId: ORG_A,
    actorUserId: world.anna,
    action: "setup.imported",
    entityType: "setup",
  });
}

function versionsOfRows() {
  return prisma.$queryRaw<{ id: string; version: string }[]>`
    SELECT id::text AS id, xmin::text AS version
    FROM organization_module_setups ORDER BY id`;
}

beforeAll(recordInTheRealRegistry);

beforeEach(async () => {
  await resetDatabase();
  resetRegistryProbe();
  world = await seedImportWorld();
  rowsOfB = await rowsOfOrganization(ORG_B);
  mail = captureMail();
});

afterEach(async () => {
  mail.restore();
  vi.restoreAllMocks();
  expect(await rowsOfOrganization(ORG_B)).toEqual(rowsOfB);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the rows of the other organization", () => {
  it("are really counted by the check that runs after every test", () => {
    expect(rowsOfB).toMatchObject({
      invitations: { rows: 1 },
      members: { rows: 1 },
      organization_module_setups: { rows: 1 },
    });
  });
});

describe("a dry run and a real run", () => {
  it.each([
    ["dryRun is true", { dryRun: true }],
    ["dryRun is left out", {}],
  ])("counts the rows and saves nothing when %s", async (_name, options) => {
    const report = await runImport(setupsImport, {
      ...intoA({ setups: THREE_ROWS }),
      ...options,
    });

    expect(report).toMatchObject({
      dryRun: true,
      created: 3,
      skipped: 0,
      problems: [],
      failure: null,
    });
    expect(await setupsOf(ORG_A)).toEqual([]);
  });

  it("saves the rows with their own dates and stable ids", async () => {
    const report = await runImport(setupsImport, {
      ...intoA({ setups: [THREE_ROWS[0]] }),
      dryRun: false,
    });

    expect(report).toMatchObject({
      dryRun: false,
      created: 1,
      skipped: 0,
      problems: [],
      failure: null,
      eventsDropped: 0,
      auditDropped: 0,
      unknownAuthors: 0,
    });
    expect(await setupsOf(ORG_A)).toEqual([
      {
        id: "c813d6cc-0056-5e63-8f12-3cc38314fe6f",
        moduleKey: "first",
        finishedAt: new Date("2024-03-01T08:00:00.000Z"),
      },
    ]);
  });

  it("skips every row in a second run and does not write them again", async () => {
    const input = { ...intoA({ setups: THREE_ROWS }), dryRun: false };
    const first = await runImport(setupsImport, input);
    const versions = await versionsOfRows();

    const second = await runImport(setupsImport, input);

    expect(first).toMatchObject({ created: 3, skipped: 0 });
    expect(second).toMatchObject({ created: 0, skipped: 3, failure: null });
    expect(await setupTitlesOf(ORG_A)).toEqual(["first", "second", "third"]);
    expect(await versionsOfRows()).toEqual(versions);
  });

  it("counts the rows that exist as skipped also in a dry run", async () => {
    await runImport(setupsImport, {
      ...intoA({ setups: [THREE_ROWS[0]] }),
      dryRun: false,
    });

    const report = await runImport(setupsImport, intoA({ setups: THREE_ROWS }));

    expect(report).toMatchObject({ created: 2, skipped: 1 });
    expect(await setupTitlesOf(ORG_A)).toEqual(["first"]);
  });

  it.each([true, false])(
    "lets a later step read the rows of an earlier step (dry run: %s)",
    async (dryRun) => {
      const definition = defineImport({
        key: "old-app",
        steps: [
          setupsStep,
          defineImportStep({
            name: "details",
            row: z.object({ id: z.string(), setupId: z.string() }),
            write: async (tx, row, ctx) => {
              await tx.organizationModuleSetup.findFirstOrThrow({
                where: {
                  id: ctx.id("setup", row.setupId),
                  organizationId: ctx.organizationId,
                },
              });
              return "skipped";
            },
          }),
        ],
      });

      const report = await runImport(definition, {
        ...intoA({ setups: THREE_ROWS, details: [{ id: "1", setupId: "19" }] }),
        dryRun,
      });

      expect(report).toMatchObject({ created: 3, skipped: 1, failure: null });
    },
  );

  it("gives a dry run more time than the 5 seconds of Prisma", async () => {
    const definition = savedThen(async (ctx, tx) => {
      await pause(5_600);
      await tx.organizationModuleSetup.count({
        where: { organizationId: ctx.organizationId },
      });
    });

    const report = await runImport(
      definition,
      intoA({ setups: [THREE_ROWS[0]] }),
    );

    expect(report).toMatchObject({ created: 1, failure: null });
  });

  it("ends a row of a real run that takes longer than timeoutMs", async () => {
    const definition = savedThen(async (ctx, tx) => {
      await pause(900);
      await tx.organizationModuleSetup.count({
        where: { organizationId: ctx.organizationId },
      });
    });

    const report = await runImport(definition, {
      ...intoA({ setups: [THREE_ROWS[0]] }),
      dryRun: false,
      timeoutMs: 300,
    });

    expect(report).toMatchObject({
      created: 0,
      failure: { step: "setups", row: 1, sourceId: "17" },
    });
    expect(await setupsOf(ORG_A)).toEqual([]);
  });

  it("throws an error of the transaction itself in a dry run", async () => {
    const lost = new Error("the connection is gone");
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(lost);

    await expect(
      runImport(setupsImport, intoA({ setups: THREE_ROWS })),
    ).rejects.toBe(lost);
  });

  it("rolls a dry run back with an error that says so", async () => {
    const transaction = vi.spyOn(prisma, "$transaction");

    await runImport(setupsImport, intoA({ setups: THREE_ROWS }));

    expect(transaction.mock.settledResults).toMatchObject([
      {
        type: "rejected",
        value: { name: "DryRunEnd", message: "the dry run is rolled back" },
      },
    ]);
  });

  it("ends a dry run that takes longer than timeoutMs", async () => {
    const definition = savedThen(async (ctx, tx) => {
      await pause(900);
      await tx.organizationModuleSetup.count({
        where: { organizationId: ctx.organizationId },
      });
    });

    const report = await runImport(definition, {
      ...intoA({ setups: [THREE_ROWS[0]] }),
      timeoutMs: 300,
    });

    expect(report.failure).toMatchObject({ step: "setups", sourceId: "17" });
  });
});

describe("rows that break the schema", () => {
  const FIVE_ROWS = [
    THREE_ROWS[0],
    { ...THREE_ROWS[1], title: "Confidential title 4711 that is far too long" },
    THREE_ROWS[2],
    { id: "20", title: "fourth", finishedAt: "2024-03-04T08:00:00.000Z" },
    { id: "21", title: "fifth", finishedAt: "Confidential text" },
  ];

  it.each([true, false])(
    "are all named by step, number and field, and nothing is written (dry run: %s)",
    async (dryRun) => {
      const write = vi.fn(setupsStep.write);

      const report = await runImport(stepThat(write), {
        ...intoA({ setups: FIVE_ROWS }),
        dryRun,
      });

      expect(report.problems).toHaveLength(2);
      expect(report.problems).toMatchObject([
        { step: "setups", row: 2, field: "title" },
        { step: "setups", row: 5, field: "finishedAt" },
      ]);
      expect(report).toMatchObject({ created: 0, skipped: 0 });
      expect(write).not.toHaveBeenCalled();
      expect(await setupsOf(ORG_A)).toEqual([]);
    },
  );

  it("are collected from every step and every field before anything is written", async () => {
    const definition = defineImport({
      key: "old-app",
      steps: [
        setupsStep,
        defineImportStep({
          name: "people",
          row: z.object({
            id: z.string(),
            contact: z.object({ email: z.email(), city: z.string() }),
          }),
          write: async () => "created",
        }),
      ],
    });

    const report = await runImport(definition, {
      ...intoA({
        setups: [THREE_ROWS[0], { ...THREE_ROWS[1], title: "" }],
        people: [{ id: "1", contact: { email: "Confidential", city: 4711 } }],
      }),
      dryRun: false,
    });

    expect(report.problems).toHaveLength(3);
    expect(report.problems).toMatchObject([
      { step: "setups", row: 2, field: "title" },
      { step: "people", row: 1, field: "contact.email" },
      { step: "people", row: 1, field: "contact.city" },
    ]);
    expect(await setupsOf(ORG_A)).toEqual([]);
  });

  it("name a row that is not an object at all", async () => {
    const report = await runImport(
      setupsImport,
      intoA({ setups: [THREE_ROWS[0], null] }),
    );

    expect(report.problems).toMatchObject([{ step: "setups", row: 2 }]);
  });
});

describe("a database error in the second of three rows", () => {
  it("keeps the first row, names the second and does not try the third", async () => {
    const write = vi.fn(setupsStep.write);

    const report = await runImport(stepThat(write), {
      ...intoA({ setups: SAME_TITLE_IN_ROW_2 }),
      dryRun: false,
    });

    expect(report).toMatchObject({
      created: 1,
      skipped: 0,
      problems: [],
      failure: {
        step: "setups",
        row: 2,
        sourceId: "18",
        error: "PrismaClientKnownRequestError P2002",
      },
    });
    expect(write).toHaveBeenCalledTimes(2);
    expect(await setupTitlesOf(ORG_A)).toEqual(["first"]);
  });

  it("lets the next run finish after the correction", async () => {
    await runImport(setupsImport, {
      ...intoA({ setups: SAME_TITLE_IN_ROW_2 }),
      dryRun: false,
    });

    const report = await runImport(setupsImport, {
      ...intoA({ setups: THREE_ROWS }),
      dryRun: false,
    });

    expect(report).toMatchObject({ created: 2, skipped: 1, failure: null });
    expect(await setupTitlesOf(ORG_A)).toEqual(["first", "second", "third"]);
  });

  it("does not start the steps after it", async () => {
    const next = vi.fn(async () => "created" as const);
    const definition = defineImport({
      key: "old-app",
      steps: [
        setupsStep,
        defineImportStep({ name: "next", row: setupRow, write: next }),
      ],
    });

    await runImport(definition, {
      ...intoA({ setups: SAME_TITLE_IN_ROW_2, next: THREE_ROWS }),
      dryRun: false,
    });

    expect(next).not.toHaveBeenCalled();
  });

  it("is found by a dry run, which saves nothing", async () => {
    const report = await runImport(
      setupsImport,
      intoA({ setups: SAME_TITLE_IN_ROW_2 }),
    );

    expect(report.failure).toMatchObject({
      step: "setups",
      row: 2,
      sourceId: "18",
    });
    expect(await setupsOf(ORG_A)).toEqual([]);
  });

  it("rolls back what the row wrote before the error", async () => {
    const report = await runImport(
      savedThen(async () => {
        throw new Error("boom");
      }),
      { ...intoA({ setups: [THREE_ROWS[0]] }), dryRun: false },
    );

    expect(report).toMatchObject({
      created: 0,
      failure: { row: 1, sourceId: "17", error: "Error" },
    });
    expect(await setupsOf(ORG_A)).toEqual([]);
  });

  it("names the row by its number when the rows have no id", async () => {
    const definition = defineImport({
      key: "old-app",
      steps: [
        defineImportStep({
          name: "notes",
          row: z.object({ text: z.string() }),
          write: async () => {
            throw new Error("boom");
          },
        }),
      ],
    });

    const report = await runImport(definition, {
      ...intoA({ notes: [{ text: "a note" }] }),
      dryRun: false,
    });

    expect(report.failure).toMatchObject({
      step: "notes",
      row: 1,
      sourceId: null,
    });
  });
});

describe("a database error that the step swallows", () => {
  const SAME_TITLE_IN_ROW_3 = [
    THREE_ROWS[0],
    THREE_ROWS[1],
    { ...THREE_ROWS[2], title: "first" },
  ];
  const RUNS = [
    ["a dry run", true, []],
    ["a real run", false, ["first"]],
  ] as const;

  function swallowing(result: "created" | "skipped" = "created") {
    return stepThat(async (tx, row, ctx) => {
      await auditOf(`before ${row.title}`);
      try {
        await setupsStep.write(tx, row, ctx);
      } catch {
        await auditOf(`swallowed ${row.title}`);
        return result;
      }
      return "created";
    });
  }

  it.each([
    ["a dry run", true, []],
    ["a real run", false, ["first", "second"]],
  ] as const)(
    "fails the last row in %s and keeps only the rows before it",
    async (_name, dryRun, saved) => {
      const report = await runImport(swallowing(), {
        ...intoA({ setups: SAME_TITLE_IN_ROW_3 }),
        dryRun,
      });

      expect(report).toMatchObject({
        created: 2,
        skipped: 0,
        failure: {
          step: "setups",
          row: 3,
          sourceId: "19",
          error: expect.stringMatching(/\S/),
        },
      });
      expect(await setupTitlesOf(ORG_A)).toEqual(saved);
    },
  );

  it.each(RUNS)(
    "names its own row and not the next one in %s",
    async (_name, dryRun, saved) => {
      const report = await runImport(swallowing(), {
        ...intoA({ setups: SAME_TITLE_IN_ROW_2 }),
        dryRun,
      });

      expect(report).toMatchObject({
        created: 1,
        skipped: 0,
        failure: {
          step: "setups",
          row: 2,
          sourceId: "18",
          error: expect.stringMatching(/\S/),
        },
      });
      expect(await setupTitlesOf(ORG_A)).toEqual(saved);
    },
  );

  it.each([
    ["created", true],
    ["created", false],
    ["skipped", true],
    ["skipped", false],
  ] as const)(
    "fails the only row when the step answers %s (dry run: %s)",
    async (result, dryRun) => {
      await prisma.organizationModuleSetup.create({
        data: {
          organizationId: ORG_A,
          moduleKey: "first",
          moduleVersion: "0.9.0",
          finishedAt: new Date("2023-01-01T00:00:00.000Z"),
        },
      });

      const report = await runImport(swallowing(result), {
        ...intoA({ setups: [THREE_ROWS[0]] }),
        dryRun,
      });

      expect(report).toMatchObject({
        created: 0,
        skipped: 0,
        failure: {
          step: "setups",
          row: 1,
          sourceId: "17",
          error: expect.stringMatching(/\S/),
        },
      });
      expect(audited).toEqual([]);
      expect(await setupsOf(ORG_A)).toMatchObject([
        { finishedAt: new Date("2023-01-01T00:00:00.000Z") },
      ]);
    },
  );

  it("leaves no audit entry of its row, only those of the saved rows", async () => {
    await runImport(swallowing(), {
      ...intoA({ setups: SAME_TITLE_IN_ROW_2 }),
      dryRun: false,
    });

    expect(audited.map(({ action }) => action)).toEqual(["before first"]);
  });

  it.each([true, false])(
    "saves nothing that the step wrote before the error (dry run: %s)",
    async (dryRun) => {
      const definition = savedThen(async (ctx, tx) => {
        await tx.organizationModuleSetup
          .create({
            data: {
              organizationId: ctx.organizationId,
              moduleKey: "first",
              moduleVersion: "1.0.0",
              finishedAt: new Date("2024-03-01T08:00:00.000Z"),
            },
          })
          .catch(() => undefined);
      });

      const report = await runImport(definition, {
        ...intoA({ setups: [THREE_ROWS[0]] }),
        dryRun,
      });

      expect(report).toMatchObject({
        created: 0,
        failure: { step: "setups", row: 1, sourceId: "17" },
      });
      expect(await setupsOf(ORG_A)).toEqual([]);
    },
  );

  it.each([true, false])(
    "does not matter when the transaction still works (dry run: %s)",
    async (dryRun) => {
      const definition = savedThen(async (ctx, tx) => {
        await tx.organizationModuleSetup
          .findFirstOrThrow({
            where: { organizationId: ctx.organizationId, moduleKey: "none" },
          })
          .catch(() => undefined);
      });

      await expect(
        runImport(definition, { ...intoA({ setups: THREE_ROWS }), dryRun }),
      ).resolves.toMatchObject({ created: 3, failure: null });
    },
  );
});

describe("the code of a database error", () => {
  it.each([true, false])(
    "is shown for a relation to nothing (dry run: %s)",
    async (dryRun) => {
      const definition = savedThen((ctx, tx) =>
        tx.invitation.create({
          data: {
            organizationId: ctx.organizationId,
            inviterId: "0190a000-0000-7000-8000-00000000ffff",
            email: "customer@example.com",
            role: "member",
            status: "pending",
            expiresAt: new Date("2027-01-01T00:00:00.000Z"),
          },
        }),
      );

      const report = await runImport(definition, {
        ...intoA({ setups: [THREE_ROWS[0]] }),
        dryRun,
      });

      expect(report.failure).toEqual({
        step: "setups",
        row: 1,
        sourceId: "17",
        error: "PrismaClientKnownRequestError P2003",
      });
    },
  );

  it("is shown for a duplicate in a dry run", async () => {
    const report = await runImport(
      setupsImport,
      intoA({ setups: SAME_TITLE_IN_ROW_2 }),
    );

    expect(report.failure).toEqual({
      step: "setups",
      row: 2,
      sourceId: "18",
      error: "PrismaClientKnownRequestError P2002",
    });
  });
});

describe("the code of a domain error", () => {
  it.each([true, false])(
    "is shown for a step that throws a declared code (dry run: %s)",
    async (dryRun) => {
      const definition = savedThen(async () => {
        throw codedError("workflows.history-exists");
      });

      const report = await runImport(definition, {
        ...intoA({ setups: [THREE_ROWS[0]] }),
        dryRun,
      });

      expect(report.failure).toEqual({
        step: "setups",
        row: 1,
        sourceId: "17",
        error: "DomainError workflows.history-exists",
      });
    },
  );
});

describe("two rows of one step with the same id", () => {
  it.each([true, false])(
    "are a problem of the later row, found before anything is written (dry run: %s)",
    async (dryRun) => {
      const write = vi.fn(setupsStep.write);

      const report = await runImport(stepThat(write), {
        ...intoA({
          setups: [
            THREE_ROWS[0],
            THREE_ROWS[1],
            { ...THREE_ROWS[2], id: "17" },
          ],
        }),
        dryRun,
      });

      expect(report).toMatchObject({
        created: 0,
        skipped: 0,
        problems: [{ step: "setups", row: 3, field: "id" }],
        failure: null,
      });
      expect(write).not.toHaveBeenCalled();
      expect(await setupsOf(ORG_A)).toEqual([]);
    },
  );
});

describe("the values of the rows", () => {
  const SECRET = "Confidential 4711";
  const SECRET_ROW = { ...THREE_ROWS[0], title: SECRET };
  const withCheckedTitle = defineImport({
    key: "old-app",
    steps: [
      defineImportStep({
        name: "setups",
        row: setupRow.superRefine((row, issues) => {
          issues.addIssue({
            code: "custom",
            path: ["title"],
            message: `${row.title} is not allowed`,
          });
        }),
        write: async () => "created",
      }),
    ],
  });

  it.each([
    ["a schema error that quotes the value", () => withCheckedTitle],
    [
      "an error of the step that quotes the value",
      () =>
        stepThat(async (_tx, row) => {
          throw new Error(`cannot save ${row.title}`, { cause: row });
        }),
    ],
    [
      "a rejection that is not an error",
      () => stepThat((_tx, row) => Promise.reject(row)),
    ],
    [
      "an error with the value in its code",
      () =>
        stepThat(async (_tx, row) => {
          throw Object.assign(new Error("boom"), { code: row.title });
        }),
    ],
    [
      "a domain error with the value in its code",
      () =>
        stepThat(async (_tx, row) => {
          throw codedError(row.title);
        }),
    ],
    [
      "a domain error with the value after the prefix of its code",
      () =>
        stepThat(async (_tx, row) => {
          throw codedError(`workflows.${row.title}`);
        }),
    ],
    [
      "an error that only has the name of a Prisma error and the value in its code",
      () =>
        stepThat(async (_tx, row) => {
          throw Object.assign(new Error("boom"), {
            name: "PrismaClientKnownRequestError",
            code: row.title,
          });
        }),
    ],
    [
      "an error of Prisma that quotes the query",
      () =>
        stepThat(async (tx, row) => {
          await tx.organizationModuleSetup.create({
            data: {
              organizationId: ORG_A,
              moduleKey: row.title,
              finishedAt: "not a date",
            } as never,
          });
          return "created";
        }),
    ],
  ])("are not in the report or the logs after %s", async (_name, build) => {
    const written: unknown[] = [];
    for (const level of ["debug", "info", "warn", "error"] as const) {
      vi.spyOn(logger, level).mockImplementation((...entry: unknown[]) => {
        written.push(entry);
      });
      vi.spyOn(console, level).mockImplementation((...entry: unknown[]) => {
        written.push(entry);
      });
    }
    vi.spyOn(console, "log").mockImplementation((...entry: unknown[]) => {
      written.push(entry);
    });

    const report = await runImport(build(), {
      ...intoA({ setups: [SECRET_ROW] }),
      dryRun: false,
    });

    const shown = inspect([report, written], { depth: null, showHidden: true });
    expect(report.problems.length + (report.failure === null ? 0 : 1)).toBe(1);
    expect(shown).not.toContain(SECRET);
    expect(shown).not.toContain("Confidential");
  });

  it("are not in the report or the logs after a domain error whose code has the shape but no message", async () => {
    const written: unknown[] = [];
    for (const level of ["debug", "info", "warn", "error"] as const) {
      vi.spyOn(logger, level).mockImplementation((...entry: unknown[]) => {
        written.push(entry);
      });
      vi.spyOn(console, level).mockImplementation((...entry: unknown[]) => {
        written.push(entry);
      });
    }
    vi.spyOn(console, "log").mockImplementation((...entry: unknown[]) => {
      written.push(entry);
    });
    const definition = stepThat(async (_tx, row) => {
      throw codedError(`workflows.${row.title}`);
    });

    const report = await runImport(definition, {
      ...intoA({ setups: [{ ...THREE_ROWS[0], title: "acme-payroll" }] }),
      dryRun: false,
    });

    expect(report.failure).toEqual({
      step: "setups",
      row: 1,
      sourceId: "17",
      error: "DomainError",
    });
    const shown = inspect([report, written], { depth: null, showHidden: true });
    expect(shown).not.toContain("acme-payroll");
  });
});

describe("side effects", () => {
  const SIDE_EFFECTS: [string, (ctx: StepContext) => Promise<unknown>][] = [
    ["sendEmail", () => sendEmail(MAIL)],
    [
      "sendEmail for the queue",
      () => sendEmail({ ...MAIL, delivery: "queued", organizationId: ORG_A }),
    ],
    [
      "enqueueJob",
      () =>
        enqueueJob(
          { organizationId: ORG_A, actorUserId: null, serviceMode: false },
          "probe.sync",
          { invitationId: "invitation-1" },
        ),
    ],
    [
      "ctx.job.enqueue",
      (ctx) => ctx.job.enqueue("probe.sync", { invitationId: "invitation-1" }),
    ],
  ];

  describe.each([true, false])("with dryRun: %s", (dryRun) => {
    it.each(SIDE_EFFECTS)(
      "%s stops the import and rolls the row back",
      async (_name, call) => {
        const report = await runImport(savedThen(call), {
          ...intoA({ setups: THREE_ROWS }),
          dryRun,
        });

        expect(report.failure).toMatchObject({
          step: "setups",
          row: 1,
          sourceId: "17",
          error: "ImportSideEffectError",
        });
        expect(await setupsOf(ORG_A)).toEqual([]);
        expect(mail.sent).toEqual([]);
        expect(enqueued).toEqual([]);
      },
    );

    it("two events reach no subscriber and are counted", async () => {
      const report = await runImport(
        savedThen(async () => {
          const { afterCommit } = await cancelInvitation();
          await afterCommit();
          await cancelInvitation();
        }),
        { ...intoA({ setups: [THREE_ROWS[0]] }), dryRun },
      );

      expect(report).toMatchObject({
        created: 1,
        eventsDropped: 2,
        failure: null,
      });
      expect(delivered).toEqual([]);
      expect(enqueued).toEqual([]);
    });
  });

  it("an audit entry of a real run has the channel SYSTEM", async () => {
    const report = await runImport(savedThen(audit), {
      ...intoA({ setups: [THREE_ROWS[0]] }),
      dryRun: false,
    });

    expect(report).toMatchObject({ created: 1, auditDropped: 0 });
    expect(audited).toEqual([
      {
        organizationId: ORG_A,
        actorUserId: world.anna,
        action: "setup.imported",
        entityType: "setup",
        channel: "SYSTEM",
      },
    ]);
  });

  it("an audit entry of a dry run is only counted", async () => {
    const report = await runImport(
      savedThen(audit),
      intoA({ setups: [THREE_ROWS[0]] }),
    );

    expect(report).toMatchObject({ created: 1, auditDropped: 1 });
    expect(audited).toEqual([]);
  });
});

describe("audit entries of a real run", () => {
  const actionsOf = () => audited.map(({ action }) => action);

  function auditedStep(after: (title: string) => Promise<void>) {
    return stepThat(async (tx, row, ctx) => {
      await auditOf(`before ${row.title}`);
      const result = await setupsStep.write(tx, row, ctx);
      await auditOf(`after ${row.title}`);
      await after(row.title);
      return result;
    });
  }

  it("are kept for the rows before a failed row and dropped for the failed row", async () => {
    const report = await runImport(
      auditedStep(async (title) => {
        if (title === "second") {
          throw new Error("boom");
        }
      }),
      { ...intoA({ setups: THREE_ROWS }), dryRun: false },
    );

    expect(report).toMatchObject({
      created: 1,
      failure: { row: 2, sourceId: "18" },
    });
    expect(await setupTitlesOf(ORG_A)).toEqual(["first"]);
    expect(actionsOf()).toEqual(["before first", "after first"]);
  });

  it("are written in the order of the calls, with the channel SYSTEM", async () => {
    await runImport(
      auditedStep(async () => undefined),
      { ...intoA({ setups: THREE_ROWS }), dryRun: false },
    );

    expect(actionsOf()).toEqual([
      "before first",
      "after first",
      "before second",
      "after second",
      "before third",
      "after third",
    ]);
    expect(audited.map(({ channel }) => channel)).toEqual([
      "SYSTEM",
      "SYSTEM",
      "SYSTEM",
      "SYSTEM",
      "SYSTEM",
      "SYSTEM",
    ]);
  });

  it("are written after the row is saved and before the next row starts", async () => {
    const seen: [string, string[]][] = [];

    await runImport(
      auditedStep(async (title) => {
        seen.push([title, actionsOf()]);
      }),
      {
        ...intoA({ setups: [THREE_ROWS[0], THREE_ROWS[1]] }),
        dryRun: false,
      },
    );

    expect(seen).toEqual([
      ["first", []],
      ["second", ["before first", "after first"]],
    ]);
  });

  it("find their row in the database", async () => {
    const saved: string[][] = [];
    auditProbe.beforeRecord = async () => {
      saved.push(await setupTitlesOf(ORG_A));
    };

    await runImport(savedThen(audit), {
      ...intoA({ setups: [THREE_ROWS[0], THREE_ROWS[1]] }),
      dryRun: false,
    });

    expect(saved).toEqual([["first"], ["first", "second"]]);
  });

  it("do not stop the import when they cannot be written", async () => {
    vi.spyOn(logger, "error").mockImplementation(() => undefined);
    auditProbe.beforeRecord = async () => {
      throw new Error("the audit log is down");
    };

    const report = await runImport(savedThen(audit), {
      ...intoA({ setups: THREE_ROWS }),
      dryRun: false,
    });

    expect(report).toMatchObject({ created: 3, failure: null });
    expect(await setupTitlesOf(ORG_A)).toEqual(["first", "second", "third"]);
  });

  it("are dropped for a row that fails in a dry run too", async () => {
    await runImport(
      auditedStep(async () => {
        throw new Error("boom");
      }),
      intoA({ setups: THREE_ROWS }),
    );

    expect(audited).toEqual([]);
  });
});

describe("rows under a name that no step has", () => {
  it.each([
    ["setup", true],
    ["setup", false],
    ["toString", false],
  ])(
    "are refused for %s before a row is written (dry run: %s)",
    async (name, dryRun) => {
      const write = vi.fn(setupsStep.write);

      await expect(
        runImport(stepThat(write), {
          ...intoA({ setups: THREE_ROWS, [name]: [THREE_ROWS[0]] }),
          dryRun,
        }),
      ).rejects.toMatchObject({
        name: "ImportRefusedError",
        reason: "unknown-step",
        message: expect.stringMatching(new RegExp(`\\b${name}\\b`)),
      });
      expect(write).not.toHaveBeenCalled();
      expect(await setupsOf(ORG_A)).toEqual([]);
    },
  );

  it("are refused also when the list is empty or other rows are bad", async () => {
    await expect(
      runImport(setupsImport, intoA({ setups: [null], setup: [] })),
    ).rejects.toMatchObject({ reason: "unknown-step" });
  });

  it("are not needed for every step", async () => {
    await expect(runImport(setupsImport, intoA({}))).resolves.toMatchObject({
      created: 0,
      problems: [],
      failure: null,
    });
  });
});

describe("the limits of an organization job", () => {
  const FORBIDDEN: [string, (tx: StepTransaction) => Promise<unknown>][] = [
    [
      "creating a row of another organization",
      (tx) =>
        tx.organizationModuleSetup.create({
          data: {
            organizationId: ORG_B,
            moduleKey: "planted",
            moduleVersion: "1.0.0",
            finishedAt: new Date("2024-03-01T08:00:00.000Z"),
          },
        }),
    ],
    [
      "changing rows of another organization",
      (tx) =>
        tx.organizationModuleSetup.updateMany({
          where: { organizationId: ORG_B },
          data: { moduleVersion: "9.9.9" },
        }),
    ],
    [
      "reading rows of another organization",
      (tx) => tx.invitation.findMany({ where: { organizationId: ORG_B } }),
    ],
    [
      "changing a user",
      (tx) =>
        tx.user.update({
          where: { id: world.marek },
          data: { role: "superadmin" },
        }),
    ],
    ["reading with raw SQL", (tx) => tx.$queryRaw`SELECT id FROM users`],
    [
      "writing with raw SQL",
      (tx) => tx.$executeRaw`UPDATE users SET role = 'superadmin'`,
    ],
  ];

  it.each(FORBIDDEN)("refuse %s", async (_name, work) => {
    const report = await runImport(
      savedThen((_ctx, tx) => work(tx)),
      { ...intoA({ setups: [THREE_ROWS[0]] }), dryRun: false },
    );

    expect(report.failure).toMatchObject({
      step: "setups",
      sourceId: "17",
      error: "TenantScopeError",
    });
    expect(await setupsOf(ORG_A)).toEqual([]);
    expect(await prisma.user.count({ where: { role: "user" } })).toBe(4);
  });

  it("hold in a dry run too", async () => {
    const report = await runImport(
      savedThen((_ctx, tx) => tx.$queryRaw`SELECT id FROM users`),
      intoA({ setups: [THREE_ROWS[0]] }),
    );

    expect(report.failure).toMatchObject({ error: "TenantScopeError" });
  });
});

describe("the context of a step", () => {
  async function contextOf(
    dryRun: boolean,
    users: Record<string, string> = {},
  ): Promise<{ job: OrganizationJobContext; scopes: unknown; id: string }> {
    let seen: Awaited<ReturnType<typeof contextOf>> | undefined;
    await runImport(
      stepThat(async (_tx, _row, ctx) => {
        await pause(1);
        seen = {
          job: ctx.job,
          id: ctx.id("request", "17"),
          scopes: {
            organizationId: ctx.organizationId,
            job: isInJobScope(),
            organization: currentOrganizationScope(),
            isDryRun: currentImport()?.dryRun,
          },
        };
        return "skipped";
      }),
      { ...intoA({ setups: [THREE_ROWS[0]] }), users, dryRun },
    );
    if (seen === undefined) {
      throw new Error("the step did not run");
    }
    return seen;
  }

  it.each([true, false])(
    "is that of a job of the organization, inside the import scope (dry run: %s)",
    async (dryRun) => {
      const { scopes } = await contextOf(dryRun);

      expect(scopes).toEqual({
        organizationId: ORG_A,
        job: true,
        organization: ORG_A,
        isDryRun: dryRun,
      });
    },
  );

  it("has a complete job context with the operator and the timezone of the organization", async () => {
    await prisma.organization.update({
      where: { id: ORG_A },
      data: { timezone: "Europe/Warsaw" },
    });

    const { job } = await contextOf(false);

    expect(job).toMatchObject({
      organizationId: ORG_A,
      actorUserId: world.anna,
      serviceMode: false,
      timezone: "Europe/Warsaw",
      attempt: 1,
      maxAttempts: 1,
      jobId: expect.any(String),
      enqueuedAt: expect.any(Date),
    });
    expect(job.signal.aborted).toBe(false);
    expect(job.log.info).toBeTypeOf("function");
    await expect(job.progress("half")).resolves.toBeUndefined();
  });

  it("makes ids from the key of the import and the organization", async () => {
    const { id } = await contextOf(false);

    expect(id).toBe("4290f81f-c5a2-5f3c-8fba-20164860726d");
  });

  it("finds a new user by the old id and counts an author who is not in the map", async () => {
    const found: (string | null)[] = [];

    const report = await runImport(
      stepThat(async (_tx, _row, ctx) => {
        found.push(ctx.userId("17"), ctx.userId("99"));
        return "skipped";
      }),
      { ...intoA({ setups: [THREE_ROWS[0]] }), users: { "17": world.marek } },
    );

    expect(found).toEqual([world.marek, null]);
    expect(report).toMatchObject({ unknownAuthors: 1, failure: null });
  });

  it.each(["constructor", "__proto__", "toString"])(
    "does not find a user for the old id %s, which every object has",
    async (oldId) => {
      const found: (string | null)[] = [];

      const report = await runImport(
        stepThat(async (_tx, _row, ctx) => {
          found.push(ctx.userId(oldId));
          return "skipped";
        }),
        { ...intoA({ setups: [THREE_ROWS[0]] }), users: {} },
      );

      expect(found).toEqual([null]);
      expect(report.unknownAuthors).toBe(1);
    },
  );

  it("knows no users when no map is given", async () => {
    const report = await runImport(
      stepThat(async (_tx, _row, ctx) => {
        ctx.userId("17");
        return "skipped";
      }),
      intoA({ setups: [THREE_ROWS[0]] }),
    );

    expect(report.unknownAuthors).toBe(1);
  });
});

describe("who may run an import", () => {
  const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";
  const write = vi.fn(setupsStep.write);

  function attempt(input: { organizationId?: string; actorUserId: string }) {
    return runImport(stepThat(write), {
      ...intoA({ setups: THREE_ROWS }),
      dryRun: false,
      ...input,
    });
  }

  async function ban(userId: string, banExpires: Date | null) {
    await prisma.user.update({
      where: { id: userId },
      data: { banned: true, banExpires },
    });
  }

  it("lets an administrator of the organization in", async () => {
    await expect(attempt({ actorUserId: world.olga })).resolves.toMatchObject({
      created: 3,
    });
  });

  it("lets an owner in whose ban has ended", async () => {
    await ban(world.anna, new Date("2020-01-01T00:00:00.000Z"));

    await expect(attempt({ actorUserId: world.anna })).resolves.toMatchObject({
      created: 3,
    });
  });

  it.each([
    ["a member without an administrator role", () => world.marek],
    ["an owner of another organization", () => world.celina],
    ["an unknown person", () => UNKNOWN_ID],
    ["a text that is not an id", () => "nobody"],
    [
      "a person banned for ever",
      async () => {
        await ban(world.anna, null);
        return world.anna;
      },
    ],
    [
      "a person whose ban has not ended",
      async () => {
        await ban(world.anna, new Date("2999-01-01T00:00:00.000Z"));
        return world.anna;
      },
    ],
  ])("refuses %s before the first step", async (_name, actor) => {
    const actorUserId = await actor();

    await expect(attempt({ actorUserId })).rejects.toMatchObject({
      name: "ImportRefusedError",
      reason: "actor-not-allowed",
      message:
        "The person who runs an import must be an active owner or administrator of the organization",
    });
    expect(write).not.toHaveBeenCalled();
    expect(await setupsOf(ORG_A)).toEqual([]);
  });

  it("refuses a superadmin without a membership", async () => {
    const service = await createUser({
      email: "service@example.com",
      role: "superadmin",
    });

    await expect(attempt({ actorUserId: service.id })).rejects.toMatchObject({
      name: "ImportRefusedError",
      reason: "actor-not-allowed",
    });
    expect(write).not.toHaveBeenCalled();
  });

  it("refuses them in a dry run too", async () => {
    await expect(
      runImport(setupsImport, {
        ...intoA({ setups: THREE_ROWS }),
        actorUserId: world.marek,
      }),
    ).rejects.toMatchObject({ reason: "actor-not-allowed" });
  });

  it.each([
    [
      "0190a000-0000-7000-8000-00000000ffff",
      "There is no organization 0190a000-0000-7000-8000-00000000ffff",
    ],
    ["no-such-organization", "There is no organization no-such-organization"],
  ])("refuses the unknown organization %s", async (organizationId, message) => {
    await expect(
      attempt({ organizationId, actorUserId: world.anna }),
    ).rejects.toMatchObject({
      name: "ImportRefusedError",
      reason: "unknown-organization",
      message,
    });
    expect(write).not.toHaveBeenCalled();
  });
});

describe("work outside the import", () => {
  async function expectOrdinaryBehaviour() {
    expect(currentImport()).toBeUndefined();
    expect(isInJobScope()).toBe(false);
    expect(currentOrganizationScope()).toBeUndefined();
    await cancelInvitation(ORG_B);
    await audit();
    await expect(sendEmail(MAIL)).resolves.toMatchObject({ ok: true });
    expect(delivered).toHaveLength(1);
    expect(enqueued).toHaveLength(1);
    expect(audited).toHaveLength(1);
    expect(audited[0]?.channel).toBeUndefined();
    expect(mail.sent).toHaveLength(1);
  }

  it.each([true, false])(
    "is not touched while an import waits (dry run: %s)",
    async (dryRun) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let enter = () => {};
      const entered = new Promise<void>((resolve) => {
        enter = resolve;
      });
      const running = runImport(
        savedThen(async () => {
          enter();
          await held;
          await cancelInvitation();
        }),
        { ...intoA({ setups: [THREE_ROWS[0]] }), dryRun },
      );
      await Promise.race([entered, running]);

      try {
        await expectOrdinaryBehaviour();
      } finally {
        release();
      }

      expect(await running).toMatchObject({ created: 1, eventsDropped: 1 });
      expect(delivered).toHaveLength(1);
    },
  );

  it("works as before after an import that failed", async () => {
    await runImport(
      savedThen(() => sendEmail(MAIL)),
      {
        ...intoA({ setups: [THREE_ROWS[0]] }),
        dryRun: false,
      },
    );

    await expectOrdinaryBehaviour();
  });

  it("works as before after an import that was refused", async () => {
    await expect(
      runImport(setupsImport, {
        ...intoA({ setups: THREE_ROWS }),
        actorUserId: world.marek,
      }),
    ).rejects.toMatchObject({ reason: "actor-not-allowed" });

    await expectOrdinaryBehaviour();
  });

  it("keeps the counters of two parallel imports apart", async () => {
    const twoEvents = savedThen(async () => {
      await cancelInvitation();
      await pause(20);
      await cancelInvitation();
    });
    const oneEvent = savedThen(() => cancelInvitation());

    const reports = await Promise.all([
      runImport(twoEvents, intoA({ setups: [THREE_ROWS[0]] })),
      runImport(oneEvent, {
        organizationId: ORG_B,
        actorUserId: world.celina,
        rows: { setups: [THREE_ROWS[1]] },
      }),
    ]);

    expect(reports).toMatchObject([
      { created: 1, eventsDropped: 2 },
      { created: 1, eventsDropped: 1 },
    ]);
  });
});
