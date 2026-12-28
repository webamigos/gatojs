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
  return requestsRegistry();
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
  approvalOf,
  createInvoice,
  outcomeOf,
} from "../../__tests__/invoice-world-fixture";
import {
  withHooks,
  withMarkPaid,
} from "../../__tests__/paid-invoice-workflow-fixture";
import {
  createPaidInvoiceWorld,
  keptRowsOf,
  paymentOf,
  type PaidInvoiceWorld,
} from "../../__tests__/paid-invoice-world-fixture";
import type { RequestRow } from "../../__tests__/transition-world-fixture";

const check = vi.fn(async () => "invoices.open-credit-note");

let world: PaidInvoiceWorld;

beforeEach(async () => {
  world = await createPaidInvoiceWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function setArchived(
  { id, organizationId }: RequestRow,
  archivedAt: Date | null,
): Promise<unknown> {
  return prisma.invitation.updateMany({
    where: { id, organizationId, expiresAt: {} },
    data: { expiresAt: archivedAt },
  });
}

async function expectCheckOnlyAfterRestore(
  record: RequestRow,
  attempt: () => Promise<string>,
): Promise<void> {
  await setArchived(record, new Date("2027-03-10T10:00:00.000Z"));
  expect(await attempt()).toBe("workflows.record-not-found");
  expect(check).not.toHaveBeenCalled();

  await setArchived(record, null);
  expect(await attempt()).toBe("invoices.open-credit-note");
  expect(check).toHaveBeenCalledTimes(1);
  expect(await keptRowsOf(record)).toEqual([]);
}

describe("check of an archived record", () => {
  it("is not asked, because the record is not found until it is restored", async () => {
    const payment = paymentOf(world.invoice, {
      paidOn: "2027-03-05",
      method: "transfer",
    });

    await expectCheckOnlyAfterRestore(world.invoice, () =>
      outcomeOf(world.pay, payment, withMarkPaid({ check })),
    );
  });

  it("is not asked for an approval either", async () => {
    const big = await createInvoice(world.anna, "12000");
    const workflow = withHooks("approve", { check });
    const approval = await approvalOf(big, workflow);

    await expectCheckOnlyAfterRestore(big, () =>
      outcomeOf(world.head, approval, workflow),
    );
  });
});
