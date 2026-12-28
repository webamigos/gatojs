import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { waitingRegistry } =
    await import("../../__tests__/waiting-registry-fixture");
  return waitingRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next-intl/server", () => {
  throw new Error("the worker has no next-intl/server");
});

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  DECIDE,
  invoiceWorkflow,
  withInvoiceApprove,
} from "../../__tests__/invoice-workflow-fixture";
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import { inJobOf } from "../../__tests__/transition-world-fixture";
import {
  invoices,
  registerEverything,
  registerOnly,
} from "../../__tests__/waiting-registry-fixture";
import {
  minuteOf,
  seedMany,
  seedRecord,
} from "../../__tests__/waiting-rows-fixture";
import { waitingRecords, type EnteredWindow } from "../waiting-records";

let world: InvoiceWorld;

beforeEach(async () => {
  probe.reset();
  registerEverything();
  world = await createInvoiceWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const SINCE_WEDNESDAY: EnteredWindow = {
  lastSentAt: new Date("2027-03-02T06:59:00.000Z"),
  until: new Date("2027-03-03T06:59:00.000Z"),
  now: new Date("2027-03-03T07:00:00.000Z"),
  timezone: "Europe/Warsaw",
};

const ON_THURSDAY: EnteredWindow = {
  lastSentAt: new Date("2027-03-02T06:59:00.000Z"),
  until: new Date("2027-03-04T06:59:00.000Z"),
  now: new Date("2027-03-04T07:00:00.000Z"),
  timezone: "Europe/Warsaw",
};

function enteredFor(person: OrgContext, enteredWithin: EnteredWindow) {
  return inJobOf(person, () =>
    waitingRecords(person, { limit: 500, enteredWithin }),
  );
}

async function labelsFor(
  person: OrgContext,
  enteredWithin: EnteredWindow,
): Promise<string[]> {
  const { rows } = await enteredFor(person, enteredWithin);
  return rows.map(({ label }) => label);
}

async function seedSince(
  sinceByAmount: Record<string, string>,
  record: { status?: string; email?: string } = {},
): Promise<void> {
  for (const [amount, since] of Object.entries(sinceByAmount)) {
    await seedRecord(world.anna, { amount, since, ...record });
  }
}

function withReminders(
  submitted: number | undefined,
  rejected?: number,
): typeof invoiceWorkflow {
  const { statuses, transitions } = invoiceWorkflow;
  return {
    ...invoiceWorkflow,
    statuses: {
      ...statuses,
      submitted: { ...statuses.submitted, remindAfterDays: submitted },
      rejected: { ...statuses.rejected, remindAfterDays: rejected },
    },
    transitions: {
      ...transitions,
      reopen: {
        from: ["rejected"],
        to: "submitted",
        permission: DECIDE,
        labelKey: "transition-submit",
        decision: true,
      },
    },
  } as typeof invoiceWorkflow;
}

describe("the records that started to wait within a period", () => {
  it("are after the last mail and up to the end of the period", async () => {
    await seedSince({
      "1": "2027-03-02T06:58:59.999Z",
      "2": "2027-03-02T06:59:00.000Z",
      "3": "2027-03-02T06:59:00.001Z",
      "4": "2027-03-03T06:59:00.000Z",
      "5": "2027-03-03T06:59:00.001Z",
      "6": "2027-03-03T06:59:59.000Z",
    });

    expect(await enteredFor(world.head, SINCE_WEDNESDAY)).toMatchObject({
      rows: [{ label: "FV 3" }, { label: "FV 4" }],
      limited: false,
      incomplete: false,
    });
  });

  it("are all up to the end of the period when there was no mail before", async () => {
    await seedSince({
      "1": "2020-01-01T00:00:00.000Z",
      "2": "2027-03-03T06:59:00.000Z",
      "3": "2027-03-03T06:59:00.001Z",
    });

    expect(
      await labelsFor(world.head, { ...SINCE_WEDNESDAY, lastSentAt: null }),
    ).toEqual(["FV 1", "FV 2"]);
  });

  it("are found behind 500 older ones, and the list is not limited", async () => {
    await seedMany(world.anna, 500, (index) => ({
      amount: "500",
      since: minuteOf("2027-02-01", index),
    }));
    await seedSince({ "900": "2027-03-02T12:00:00.000Z" });

    expect(await enteredFor(world.head, SINCE_WEDNESDAY)).toMatchObject({
      rows: [{ label: "FV 900" }],
      limited: false,
    });
  });

  it("are limited when more than 500 of them wait", async () => {
    await seedMany(world.anna, 501, (index) => ({
      amount: "500",
      since: minuteOf("2027-03-02", 420 + index),
    }));

    const { rows, limited } = await enteredFor(world.head, SINCE_WEDNESDAY);

    expect(rows).toHaveLength(500);
    expect(limited).toBe(true);
  });

  it("are only the ones that the condition of the registration keeps", async () => {
    registerOnly({
      invoices: [
        invoices({
          where: () => ({
            OR: [{ email: "one@example.com" }, { email: "two@example.com" }],
            createdAt: { gte: new Date("2027-03-01T00:00:00.000Z") },
          }),
          workflow: withReminders(3),
        }),
      ],
    });
    await seedSince(
      { "1": "2027-02-28T12:00:00.000Z", "2": "2027-03-01T12:00:00.000Z" },
      { email: "one@example.com" },
    );
    await seedSince(
      { "3": "2027-03-03T12:00:00.000Z" },
      { email: "two@example.com" },
    );
    await seedSince({
      "4": "2027-03-01T12:00:00.000Z",
      "5": "2027-03-03T12:00:00.000Z",
    });

    expect(await labelsFor(world.head, ON_THURSDAY)).toEqual(["FV 2", "FV 3"]);
  });

  it("belong to the organization of the person", async () => {
    await seedRecord(world.neighbour, {
      amount: "900",
      since: "2027-03-02T12:00:00.000Z",
    });

    expect(await labelsFor(world.ola, SINCE_WEDNESDAY)).toEqual([]);
  });
});

describe("the records whose reminder is due", () => {
  it("are the ones of the days between the last mail and today, with both midnights", async () => {
    registerOnly({ invoices: [invoices({ workflow: withReminders(3) })] });
    await seedSince({
      "1": "2027-02-27T22:59:59.999Z",
      "2": "2027-02-27T23:00:00.000Z",
      "3": "2027-03-01T22:59:59.999Z",
      "4": "2027-03-01T23:00:00.000Z",
    });

    expect(await labelsFor(world.head, ON_THURSDAY)).toEqual(["FV 2", "FV 3"]);
  });

  it("come together with the new ones, the oldest first, and each one once", async () => {
    registerOnly({ invoices: [invoices({ workflow: withReminders(1) })] });
    await seedSince({
      "1": "2027-03-02T06:00:00.000Z",
      "2": "2027-03-03T12:00:00.000Z",
      "3": "2027-03-04T06:00:00.000Z",
    });

    expect(await labelsFor(world.head, ON_THURSDAY)).toEqual([
      "FV 1",
      "FV 2",
      "FV 3",
    ]);
  });

  it("follow the days of their own status", async () => {
    registerOnly({ invoices: [invoices({ workflow: withReminders(3, 5) })] });
    await seedSince({ "3": "2027-03-01T12:00:00.000Z" });
    await seedSince(
      { "4": "2027-03-01T12:00:01.000Z" },
      { status: "rejected" },
    );
    await seedSince(
      { "5": "2027-02-27T12:00:00.000Z" },
      { status: "rejected" },
    );

    expect(await labelsFor(world.head, ON_THURSDAY)).toEqual(["FV 5", "FV 3"]);
  });

  it("do not include a record in a status without a reminder", async () => {
    registerOnly({
      invoices: [invoices({ workflow: withReminders(undefined, 3) })],
    });
    await seedSince({ "1": "2027-03-01T12:00:00.000Z" });
    await seedSince(
      { "2": "2027-03-01T12:00:00.000Z" },
      { status: "rejected" },
    );

    expect(await labelsFor(world.head, ON_THURSDAY)).toEqual(["FV 2"]);
  });

  it("do not include a record that the person cannot decide about", async () => {
    registerOnly({
      invoices: [
        invoices({
          workflow: {
            ...withInvoiceApprove({ refuse: () => "invoices.hidden" }),
            statuses: withReminders(3).statuses,
          },
        }),
      ],
    });
    await seedSince({ "1": "2027-03-01T12:00:00.000Z" });

    expect(await labelsFor(world.head, ON_THURSDAY)).toEqual([]);
  });
});
