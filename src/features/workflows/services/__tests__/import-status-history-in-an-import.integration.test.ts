import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { paidInvoiceConfig } =
    await import("../../__tests__/paid-invoice-access-fixture");
  return {
    default: {
      ...paidInvoiceConfig,
      security: { requestTenantGuard: "error" },
    },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return {
    ...requestsRegistry(),
    ...(await import("@/test/message-registry")).messageRegistry(),
  };
});
vi.mock("@/modules.data.generated", async () => {
  const { paidInvoiceModules } =
    await import("../../__tests__/paid-invoice-access-fixture");
  return { modules: paidInvoiceModules };
});

import { prisma } from "@/shared/lib/prisma";
import {
  OLD_INVOICES,
  runInvoiceImport,
  type OldInvoice,
} from "../../__tests__/invoice-import-fixture";
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";

const WRONG_SECOND_INVOICE: readonly OldInvoice[] = [
  OLD_INVOICES[0]!,
  { ...OLD_INVOICES[1]!, status: "approved" },
];

let world: InvoiceWorld;

beforeEach(async () => {
  probe.reset();
  world = await createInvoiceWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function amountsIn(organizationId: string): Promise<string[]> {
  const invoices = await prisma.invitation.findMany({
    where: { organizationId },
    orderBy: { role: "asc" },
  });
  return invoices.map(({ role, status }) => `${role} ${status}`);
}

function historyIn(organizationId: string) {
  return prisma.statusChange.findMany({
    where: { organizationId },
    select: {
      id: true,
      toStatus: true,
      createdAt: true,
      source: true,
      importedAuthor: true,
      actorUserId: true,
    },
    orderBy: { createdAt: "asc" },
  });
}

describe("an import whose step creates a record and imports its history", () => {
  it("counts the records and saves nothing in a dry run", async () => {
    const report = await runInvoiceImport(world.ola, OLD_INVOICES, {
      dryRun: true,
    });

    expect(report).toMatchObject({
      dryRun: true,
      created: 2,
      skipped: 0,
      problems: [],
      failure: null,
      eventsDropped: 0,
      auditDropped: 0,
    });
    expect(await amountsIn(world.orgA)).toEqual([]);
    expect(await historyIn(world.orgA)).toEqual([]);
  });

  it("saves the records with their history and tells nobody", async () => {
    const report = await runInvoiceImport(world.ola, OLD_INVOICES, {
      dryRun: false,
    });

    expect(report).toMatchObject({
      dryRun: false,
      created: 2,
      skipped: 0,
      failure: null,
      eventsDropped: 0,
      auditDropped: 0,
    });
    expect(await amountsIn(world.orgA)).toEqual([
      "500 approved",
      "700 submitted",
    ]);
    expect(await historyIn(world.orgA)).toMatchObject([
      {
        toStatus: "draft",
        createdAt: new Date("2020-01-02T00:00:00.000Z"),
        source: "import",
        importedAuthor: "J. Smith",
        actorUserId: world.ola.userId,
      },
      {
        toStatus: "submitted",
        createdAt: new Date("2020-01-03T00:00:00.000Z"),
        source: "import",
        importedAuthor: null,
        actorUserId: world.ola.userId,
      },
      {
        toStatus: "approved",
        createdAt: new Date("2020-01-05T00:00:00.000Z"),
        source: "import",
        importedAuthor: "A. Jones",
        actorUserId: world.ola.userId,
      },
      {
        toStatus: "submitted",
        createdAt: new Date("2020-02-01T00:00:00.000Z"),
        source: "import",
        importedAuthor: "J. Smith",
        actorUserId: world.ola.userId,
      },
    ]);
    expect(probe.events).toEqual([]);
    expect(probe.jobs).toEqual([]);
    expect(probe.audits).toEqual([]);
  });

  it("skips the records in a second run and keeps the same rows", async () => {
    await runInvoiceImport(world.ola, OLD_INVOICES, { dryRun: false });
    const first = await historyIn(world.orgA);

    const report = await runInvoiceImport(world.ola, OLD_INVOICES, {
      dryRun: false,
    });

    expect(report).toMatchObject({ created: 0, skipped: 2, failure: null });
    expect(first).toHaveLength(4);
    expect(await historyIn(world.orgA)).toEqual(first);
  });

  it("saves no record without its history, and continues after a correction", async () => {
    const failed = await runInvoiceImport(world.ola, WRONG_SECOND_INVOICE, {
      dryRun: false,
    });

    expect(failed).toMatchObject({
      created: 1,
      failure: { step: "invoices", row: 2, sourceId: "18" },
    });
    expect(await amountsIn(world.orgA)).toEqual(["500 approved"]);
    expect(await historyIn(world.orgA)).toHaveLength(3);

    const corrected = await runInvoiceImport(world.ola, OLD_INVOICES, {
      dryRun: false,
    });

    expect(corrected).toMatchObject({ created: 1, skipped: 1, failure: null });
    expect(await historyIn(world.orgA)).toHaveLength(4);
  });

  it("finds a wrong history already in the dry run", async () => {
    const report = await runInvoiceImport(world.ola, WRONG_SECOND_INVOICE, {
      dryRun: true,
    });

    expect(report).toMatchObject({
      created: 1,
      failure: { step: "invoices", row: 2, sourceId: "18" },
    });
    expect(await historyIn(world.orgA)).toEqual([]);
  });

  it("keeps the same source in two organizations apart", async () => {
    await runInvoiceImport(world.neighbour, OLD_INVOICES, { dryRun: false });
    const ofBeta = await historyIn(world.orgB);
    expect(await historyIn(world.orgA)).toEqual([]);

    const report = await runInvoiceImport(world.ola, OLD_INVOICES, {
      dryRun: false,
    });

    expect(report).toMatchObject({ created: 2, skipped: 0, failure: null });
    expect(await historyIn(world.orgA)).toHaveLength(4);
    expect(ofBeta).toHaveLength(4);
    expect(await historyIn(world.orgB)).toEqual(ofBeta);
  });
});
