import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { trackAudit } from "@/shared/lib/audit";
import { emitEvent } from "@/shared/lib/events";
import {
  defineImport,
  defineImportStep,
} from "@/shared/lib/import/define-import";
import { runImport } from "@/shared/lib/import/run-import";
import {
  ORG_A,
  ORG_B,
  seedImportWorld,
  type ImportWorld,
} from "@/shared/lib/import/__tests__/import-world.fixture";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { resetDatabase } from "@/test/integration/database";
import { rowsOfOrganization } from "@/test/integration/organization-rows";

const ROWS = [
  { id: "1", key: "invoice", last: 41 },
  { id: "2", key: "offer", last: 7 },
];

type Work = (work: {
  enqueue: (name: string, payload: unknown) => Promise<unknown>;
}) => Promise<unknown>;

let world: ImportWorld;
let rowsOfB: Awaited<ReturnType<typeof rowsOfOrganization>>;

function sequencesImport(work: Work) {
  return defineImport({
    key: "old-app",
    steps: [
      defineImportStep({
        name: "sequences",
        row: z.object({ id: z.string(), key: z.string(), last: z.number() }),
        write: async (tx, row, ctx) => {
          const id = ctx.id("sequence", row.id);
          const existing = await tx.numberSequence.findFirst({
            where: { id, organizationId: ctx.organizationId },
            select: { id: true },
          });
          if (existing) {
            return "skipped";
          }
          await tx.numberSequence.create({
            data: {
              id,
              organizationId: ctx.organizationId,
              key: row.key,
              period: "2024",
              lastValue: row.last,
            },
          });
          await work({
            enqueue: (name, payload) => ctx.job.enqueue(name, payload),
          });
          return "created";
        },
      }),
    ],
  });
}

function importInto(work: Work, dryRun: boolean) {
  return runImport(sequencesImport(work), {
    organizationId: ORG_A,
    actorUserId: world.anna,
    rows: { sequences: ROWS },
    dryRun,
  });
}

const deleteUpload = () =>
  emitEvent({ organizationId: ORG_A, actorUserId: null }, "uploads.deleted", {
    uploadId: "0190a000-0000-7000-8000-00000000c001",
  } as never);

const audit = () =>
  trackAudit({
    organizationId: ORG_A,
    actorUserId: world.anna,
    action: "sequence.imported",
    entityType: "sequence",
  });

const sequences = () =>
  prisma.numberSequence.findMany({
    where: { organizationId: ORG_A },
    orderBy: { key: "asc" },
    select: { key: true, lastValue: true, updatedAt: true },
  });

const auditRows = () =>
  prisma.auditLog.findMany({
    where: { organizationId: ORG_A },
    select: { action: true, channel: true, userId: true },
  });

const outboxRows = () =>
  withoutTenantScope("test: every row of the outbox", () =>
    prisma.jobOutbox.count(),
  );

const deliveredRows = async () => [
  await prisma.webhookEvent.count({ where: { organizationId: ORG_A } }),
  await prisma.webhookDelivery.count({ where: { organizationId: ORG_A } }),
];

beforeEach(async () => {
  await resetDatabase();
  world = await seedImportWorld();
  await prisma.webhookEndpoint.create({
    data: {
      organizationId: ORG_A,
      url: "https://hooks.example.com/in",
      description: "ERP",
      events: ["uploads.deleted"],
      secretCiphertext: "sealed",
    },
  });
  rowsOfB = await rowsOfOrganization(ORG_B);
});

afterEach(async () => {
  expect(await rowsOfOrganization(ORG_B)).toEqual(rowsOfB);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an import next to jobs, webhooks and audit-logs", () => {
  it("the same event outside an import does put the webhook job in the outbox", async () => {
    await deleteUpload();

    expect(await outboxRows()).toBe(1);
  });

  it.each([true, false])(
    "events of an import leave the outbox and the webhooks empty (dry run: %s)",
    async (dryRun) => {
      const report = await importInto(deleteUpload, dryRun);

      expect(report).toMatchObject({
        created: 2,
        eventsDropped: 2,
        failure: null,
      });
      expect(await outboxRows()).toBe(0);
      expect(await deliveredRows()).toEqual([0, 0]);
    },
  );

  it.each([true, false])(
    "a job of a step is refused, and the row and the outbox stay empty (dry run: %s)",
    async (dryRun) => {
      const report = await importInto(
        ({ enqueue }) => enqueue("uploads.cleanup", {}),
        dryRun,
      );

      expect(report.failure).toMatchObject({
        step: "sequences",
        sourceId: "1",
        error: "ImportSideEffectError",
      });
      expect(await sequences()).toEqual([]);
      expect(await outboxRows()).toBe(0);
    },
  );

  it("an audit entry of a real run is in the audit log with the channel SYSTEM", async () => {
    await importInto(audit, false);

    expect(await auditRows()).toEqual([
      { action: "sequence.imported", channel: "SYSTEM", userId: world.anna },
      { action: "sequence.imported", channel: "SYSTEM", userId: world.anna },
    ]);
  });

  it("the audit log says nothing about a row that was rolled back", async () => {
    let calls = 0;

    const report = await importInto(async () => {
      await audit();
      calls += 1;
      if (calls === 2) {
        throw new Error("boom");
      }
    }, false);

    expect(report).toMatchObject({ created: 1, failure: { sourceId: "2" } });
    expect(await auditRows()).toEqual([
      { action: "sequence.imported", channel: "SYSTEM", userId: world.anna },
    ]);
  });

  it("a dry run writes no audit entry and counts them", async () => {
    const report = await importInto(audit, true);

    expect(report).toMatchObject({ created: 2, auditDropped: 2 });
    expect(await auditRows()).toEqual([]);
  });

  it("a second run leaves updatedAt of the rows as it was", async () => {
    await importInto(async () => undefined, false);
    const before = await sequences();

    const report = await importInto(async () => undefined, false);

    expect(report).toMatchObject({ created: 0, skipped: 2 });
    expect(before).toMatchObject([
      { key: "invoice", lastValue: 41 },
      { key: "offer", lastValue: 7 },
    ]);
    expect(await sequences()).toEqual(before);
  });
});
