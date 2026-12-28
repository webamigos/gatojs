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
  (await import("../../__tests__/digest-registry-fixture")).digestRegistry(),
);
// WHY: the registry already has the access rules of the project config in it.
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return {
    modules: waitingModules.map((moduleDef) =>
      moduleDef.key === "workflows"
        ? { ...moduleDef, roles: ["owner"] }
        : moduleDef,
    ),
  };
});
vi.mock("next-intl/server", () => {
  throw new Error("the worker has no next-intl/server");
});

import { prisma } from "@/shared/lib/prisma";
import { mailQueue } from "../../__tests__/digest-registry-fixture";
import { runDigest } from "../../__tests__/digest-world-fixture";
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import {
  lastSentOf,
  saveSetting,
} from "../../__tests__/mail-setting-rows-fixture";
import { takeMails } from "../../__tests__/queued-mails-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  invoices,
  registerOnly,
} from "../../__tests__/waiting-registry-fixture";
import { seedRecord } from "../../__tests__/waiting-rows-fixture";

const TUESDAY = "2027-03-02T07:00:00.000Z";

let world: InvoiceWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(TUESDAY) });
  probe.reset();
  mailQueue.reset();
  registerOnly({ invoices: [invoices()] });
  world = await createInvoiceWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project that opens the waiting list only to owners", () => {
  it("sends the mail only to them, and the date of the others does not move", async () => {
    await saveSetting(world.head, {
      enabled: true,
      lastSentAt: "2027-03-01T06:59:00.000Z",
    });
    await seedRecord(world.anna, {
      amount: "12000",
      since: "2027-03-01T10:00:00.000Z",
    });

    expect(
      await runDigest({ organizationId: world.orgA, at: TUESDAY }),
    ).toEqual({ sent: 1 });

    expect((await takeMails()).map(({ to }) => to)).toEqual([
      "ola@example.com",
    ]);
    expect(await lastSentOf(world.ola)).toBe("2027-03-02T06:59:00.000Z");
    expect(await lastSentOf(world.head)).toBe("2027-03-01T06:59:00.000Z");
    expect(await lastSentOf(world.fin)).toBeNull();
  });
});
