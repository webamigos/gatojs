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
// WHY: no core model can be archived, so expiresAt plays archivedAt: the client hides a record
// with this date unless a query names the field, as the archive filter does.
vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/shared/lib/prisma")>();
  const prisma = original.prisma.$extends({
    query: {
      invitation: {
        async $allOperations({ operation, args, query }) {
          const { where = {} } = args as { where?: object };
          return operation.startsWith("create") || "expiresAt" in where
            ? query(args)
            : query({
                ...args,
                where: { ...where, expiresAt: null },
              } as typeof args);
        },
      },
    },
  });
  return { ...original, prisma };
});

import { prisma } from "@/shared/lib/prisma";
import {
  changesIn,
  importOutcome,
} from "../../__tests__/imported-history-fixture";
import {
  OLD_INVOICES,
  runInvoiceImport,
  type AfterHistory,
} from "../../__tests__/invoice-import-fixture";
import {
  createPaidInvoiceWorld,
  type PaidInvoiceWorld,
} from "../../__tests__/paid-invoice-world-fixture";

const ARCHIVED_AT = new Date("2020-03-01T08:00:00.000Z");

let world: PaidInvoiceWorld;

beforeEach(async () => {
  world = await createPaidInvoiceWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const archive: AfterHistory = (tx, { id, organizationId }) =>
  tx.invitation.updateMany({
    where: { id, organizationId, expiresAt: {} },
    data: { expiresAt: ARCHIVED_AT },
  });

describe("the history of an archived record", () => {
  it("is not imported, because the record is not found, as in a transition", async () => {
    await archive(prisma, world.invoice);

    expect(await importOutcome(world.invoice)).toBe(
      "workflows.record-not-found",
    );
    expect(await changesIn(world.orgA)).toEqual([]);
  });

  it("is imported by a step that archives the record after its history", async () => {
    const run = () =>
      runInvoiceImport(world.ola, [OLD_INVOICES[0]!], {
        dryRun: false,
        afterHistory: archive,
      });

    expect(await run()).toMatchObject({ created: 1, failure: null });
    const first = await changesIn(world.orgA);
    expect(first).toHaveLength(3);

    expect(await run()).toMatchObject({
      created: 0,
      skipped: 1,
      failure: null,
    });
    expect(await changesIn(world.orgA)).toEqual(first);
    expect(
      await prisma.invitation.count({
        where: { organizationId: world.orgA, expiresAt: ARCHIVED_AT },
      }),
    ).toBe(1);
  });
});
