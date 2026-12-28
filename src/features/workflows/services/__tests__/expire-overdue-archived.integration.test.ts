import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () =>
  (await import("../../__tests__/expiry-registry-fixture")).expiryRegistry(),
);
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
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
import { withExpiry } from "../../__tests__/expiring-workflow-fixture";
import {
  expiringInvoices,
  orderedId,
  runExpiry,
} from "../../__tests__/expiry-world-fixture";
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  historyOf,
  inRequestOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import { registerOnly } from "../../__tests__/waiting-registry-fixture";
import { seedRecord } from "../../__tests__/waiting-rows-fixture";
import { restartWaiting } from "../../api";

const MARCH_1 = "2027-03-01T10:00:00.000Z";
const APRIL_1 = "2027-03-31T22:20:00.000Z";
const APRIL_2 = "2027-04-01T22:20:00.000Z";

let world: InvoiceWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(MARCH_1) });
  probe.reset();
  registerOnly({ invoices: [expiringInvoices()] });
  world = await createInvoiceWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function run(at: string) {
  return runExpiry({ organizationId: world.orgA, at });
}

function setArchived(
  { id, organizationId }: RequestRow,
  archivedAt: Date | null,
): Promise<unknown> {
  return prisma.invitation.updateMany({
    where: { id, organizationId, expiresAt: {} },
    data: { expiresAt: archivedAt },
  });
}

async function storedStatus({ id, organizationId }: RequestRow) {
  const { status } = await prisma.invitation.findFirstOrThrow({
    where: { id, organizationId, expiresAt: {} },
    select: { status: true },
  });
  return status;
}

describe("an archived record", () => {
  it("is not touched, and expires in the next run after it is restored", async () => {
    const record = await seedRecord(world.anna, {
      amount: "1",
      since: MARCH_1,
    });
    await setArchived(record, new Date("2027-03-10T10:00:00.000Z"));

    expect(await run(APRIL_1)).toEqual({ expired: 0, refused: 0 });
    expect(await storedStatus(record)).toBe("submitted");
    expect(await historyOf(world.orgA)).toEqual([]);

    await setArchived(record, null);

    expect(await run(APRIL_2)).toEqual({ expired: 1, refused: 0 });
    expect(await storedStatus(record)).toBe("expired");
  });

  it("gets a new period when the restore calls restartWaiting", async () => {
    const record = await seedRecord(world.anna, {
      amount: "1",
      since: MARCH_1,
    });
    await setArchived(record, new Date("2027-03-10T10:00:00.000Z"));
    await setArchived(record, null);
    vi.setSystemTime(new Date("2027-03-20T10:00:00.000Z"));
    await inRequestOf(world.anna, () =>
      prisma.$transaction((tx) =>
        restartWaiting(tx, withExpiry(), world.anna, {
          recordId: record.id,
          from: "submitted",
        }),
      ),
    );

    expect(await run(APRIL_1)).toEqual({ expired: 0, refused: 0 });
    expect(await run("2027-04-19T21:59:00.000Z")).toEqual({
      expired: 0,
      refused: 0,
    });
    expect(await run("2027-04-19T22:20:00.000Z")).toEqual({
      expired: 1,
      refused: 0,
    });
  });

  it("is not touched when it is archived after the search, and the run completes", async () => {
    const [first, second] = [
      await seedRecord(world.anna, {
        id: orderedId(1),
        amount: "1",
        since: MARCH_1,
      }),
      await seedRecord(world.anna, {
        id: orderedId(2),
        amount: "2",
        since: MARCH_1,
      }),
    ];
    probe.onEvent = async () => {
      await setArchived(second, new Date(APRIL_1));
    };

    expect(await run(APRIL_1)).toEqual({ expired: 1, refused: 0 });
    expect(await storedStatus(first)).toBe("expired");
    expect(await storedStatus(second)).toBe("submitted");
    expect(await historyOf(world.orgA)).toHaveLength(1);
  });
});
