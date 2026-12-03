import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createJobEnqueuer,
  createJobRegistry,
  type EffectiveSchedule,
  type EnqueueJob,
  type JobMap,
  type ScheduleMap,
} from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { jobRuntime } from "../../job-runtime";
import { runOrganizationSchedulesTick } from "../organization-schedules";

const SCHEDULE_ID = "invoices.daily-summary";
const JOB = "invoices.summarize";
const WARSAW = "Europe/Warsaw";
const NEW_YORK = "America/New_York";
const APP_TIMEZONE = "Asia/Tokyo";
const FRIDAY_WARSAW_SLOT = "2026-11-27T07:00:00.000Z";
const FRIDAY_NEW_YORK_SLOT = "2026-11-27T13:00:00.000Z";

const schedule: EffectiveSchedule = {
  id: SCHEDULE_ID,
  module: "invoices",
  job: JOB,
  scope: "organization",
  cron: "0 8 * * 1-5",
  timezone: "organization",
  settings: {},
};

const registry = createJobRegistry({
  jobs: [
    {
      module: "invoices",
      value: {
        [JOB]: {
          scope: "organization",
          payload: z.object({}),
          run: () => undefined,
        },
      } as unknown as JobMap,
    },
  ],
  schedules: [
    {
      module: "invoices",
      value: {
        [SCHEDULE_ID]: {
          job: JOB,
          cron: "0 8 * * 1-5",
          timezone: "organization",
          enabledByDefault: true,
        },
      } as unknown as ScheduleMap,
    },
  ],
});

const realEnqueue: EnqueueJob = createJobEnqueuer({
  registry: () => registry,
  runtimes: () => [jobRuntime],
});

interface Orgs {
  warsaw: { id: string };
  newYork: { id: string };
  tokyoDefault: { id: string };
}

let orgs: Orgs;

async function createOrg(
  name: string,
  timezone: string | null,
  createdAt: string,
) {
  const user = await createUser({ email: `${name.toLowerCase()}@x.example` });
  const org = await createOrganization({
    name,
    createdAt: new Date(createdAt),
    members: [{ userId: user.id, role: "owner" }],
  });
  await prisma.organization.update({
    where: { id: org.id },
    data: { timezone },
  });
  return org;
}

async function seedSlot(organizationId: string, lastSlotAt: string) {
  await withoutTenantScope("test: slot fixture", () =>
    prisma.jobOrganizationSlot.create({
      data: {
        organizationId,
        scheduleId: SCHEDULE_ID,
        lastSlotAt: new Date(lastSlotAt),
      },
    }),
  );
}

async function slotOf(organizationId: string): Promise<string | undefined> {
  const row = await prisma.jobOrganizationSlot.findFirst({
    where: { organizationId, scheduleId: SCHEDULE_ID },
  });
  return row?.lastSlotAt.toISOString();
}

async function outboxRows() {
  return withoutTenantScope("test: read every outbox row", () =>
    prisma.jobOutbox.findMany({ orderBy: { createdAt: "asc" } }),
  );
}

async function outboxOf(organizationId: string) {
  return prisma.jobOutbox.findMany({ where: { organizationId } });
}

async function tick(
  now: string,
  overrides: {
    enqueue?: EnqueueJob;
    batchSize?: number;
    schedules?: EffectiveSchedule[];
  } = {},
) {
  await runOrganizationSchedulesTick({
    schedules: overrides.schedules ?? [schedule],
    now: new Date(now),
    appTimezone: APP_TIMEZONE,
    enqueue: overrides.enqueue ?? realEnqueue,
    batchSize: overrides.batchSize,
  });
}

async function seedAllOrganizations() {
  await seedSlot(orgs.warsaw.id, FRIDAY_WARSAW_SLOT);
  await seedSlot(orgs.newYork.id, FRIDAY_NEW_YORK_SLOT);
  await seedSlot(orgs.tokyoDefault.id, "2026-11-26T23:00:00.000Z");
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await resetDatabase();
  orgs = {
    warsaw: await createOrg("Warsaw Org", WARSAW, "2026-01-01T00:00:00.000Z"),
    newYork: await createOrg(
      "New York Org",
      NEW_YORK,
      "2026-01-02T00:00:00.000Z",
    ),
    tokyoDefault: await createOrg(
      "Default Org",
      null,
      "2026-01-03T00:00:00.000Z",
    ),
  };
});

afterAll(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await prisma.$disconnect();
});

describe("runOrganizationSchedulesTick claims", () => {
  it("claims Warsaw's 08:00 slot at 07:00Z and leaves New York's slot untouched", async () => {
    await seedAllOrganizations();

    await tick("2026-11-30T07:00:30.000Z");

    expect(await slotOf(orgs.warsaw.id)).toBe("2026-11-30T07:00:00.000Z");
    expect(await slotOf(orgs.newYork.id)).toBe(FRIDAY_NEW_YORK_SLOT);
    expect(await outboxOf(orgs.newYork.id)).toEqual([]);
    const warsawRows = await outboxOf(orgs.warsaw.id);
    expect(warsawRows).toHaveLength(1);
    expect(warsawRows[0]).toMatchObject({
      organizationId: orgs.warsaw.id,
      job: JOB,
      dispatchedAt: null,
      envelope: {
        v: 1,
        organizationId: orgs.warsaw.id,
        actorUserId: null,
        serviceMode: false,
        payload: {},
      },
    });
  });

  it("claims New York's 08:00 slot at 13:00Z and does not repeat Warsaw's", async () => {
    await seedAllOrganizations();
    await tick("2026-11-30T07:00:30.000Z");

    await tick("2026-11-30T13:00:30.000Z");

    expect(await slotOf(orgs.newYork.id)).toBe("2026-11-30T13:00:00.000Z");
    expect(await slotOf(orgs.warsaw.id)).toBe("2026-11-30T07:00:00.000Z");
    expect(await outboxOf(orgs.newYork.id)).toHaveLength(1);
    expect(await outboxOf(orgs.warsaw.id)).toHaveLength(1);
  });

  it("uses the organization's own zone, not the app default zone", async () => {
    await seedAllOrganizations();

    await tick("2026-11-30T07:00:30.000Z");

    expect(await outboxOf(orgs.warsaw.id)).toHaveLength(1);
    expect(await outboxOf(orgs.tokyoDefault.id)).toEqual([]);
  });

  it("falls back to the app default zone for an organization without a timezone", async () => {
    await seedAllOrganizations();

    await tick("2026-11-29T23:00:30.000Z");

    expect(await slotOf(orgs.tokyoDefault.id)).toBe("2026-11-29T23:00:00.000Z");
    expect(await outboxOf(orgs.tokyoDefault.id)).toHaveLength(1);
    expect(await outboxOf(orgs.warsaw.id)).toEqual([]);
    expect(await outboxOf(orgs.newYork.id)).toEqual([]);
  });

  it("enqueues with jobKey scheduleId-slotISO so the same key is a duplicate", async () => {
    await seedAllOrganizations();
    await tick("2026-11-30T07:00:30.000Z");

    const again = await realEnqueue(
      { organizationId: orgs.warsaw.id, actorUserId: null, serviceMode: false },
      JOB,
      {},
      { jobKey: "invoices.daily-summary-2026-11-30T07:00:00.000Z" },
    );
    const other = await realEnqueue(
      { organizationId: orgs.warsaw.id, actorUserId: null, serviceMode: false },
      JOB,
      {},
      { jobKey: "invoices.daily-summary-2026-11-30T07:01:00.000Z" },
    );

    expect(again.duplicate).toBe(true);
    expect(other.duplicate).toBe(false);
  });

  it("ignores schedules that are not organization-timezone schedules", async () => {
    await seedAllOrganizations();

    await tick("2026-11-30T07:00:30.000Z", {
      schedules: [{ ...schedule, timezone: WARSAW }],
    });

    expect(await outboxRows()).toEqual([]);
    expect(await slotOf(orgs.warsaw.id)).toBe(FRIDAY_WARSAW_SLOT);
  });

  it("claims every organization when batches are smaller than the organization count", async () => {
    await seedSlot(orgs.warsaw.id, FRIDAY_WARSAW_SLOT);
    const second = await createOrg(
      "Second",
      WARSAW,
      "2026-01-04T00:00:00.000Z",
    );
    const third = await createOrg("Third", WARSAW, "2026-01-05T00:00:00.000Z");
    await seedSlot(second.id, FRIDAY_WARSAW_SLOT);
    await seedSlot(third.id, FRIDAY_WARSAW_SLOT);

    await tick("2026-11-30T07:00:30.000Z", { batchSize: 1 });

    expect(await outboxOf(orgs.warsaw.id)).toHaveLength(1);
    expect(await outboxOf(second.id)).toHaveLength(1);
    expect(await outboxOf(third.id)).toHaveLength(1);
  });
});

describe("runOrganizationSchedulesTick idempotence", () => {
  it("enqueues once when run twice in the same minute", async () => {
    await seedAllOrganizations();

    await tick("2026-11-30T07:00:10.000Z");
    await tick("2026-11-30T07:00:40.000Z");

    expect(await outboxOf(orgs.warsaw.id)).toHaveLength(1);
    expect(await slotOf(orgs.warsaw.id)).toBe("2026-11-30T07:00:00.000Z");
  });

  it("enqueues once when several ticks race for the same slot", async () => {
    await seedAllOrganizations();
    let enqueueCalls = 0;
    const counting: EnqueueJob = (...args) => {
      enqueueCalls += 1;
      return realEnqueue(...args);
    };

    await Promise.all(
      Array.from({ length: 6 }, () =>
        tick("2026-11-30T07:00:30.000Z", { enqueue: counting }),
      ),
    );

    expect(enqueueCalls).toBe(1);
    expect(await outboxOf(orgs.warsaw.id)).toHaveLength(1);
  });
});

describe("runOrganizationSchedulesTick atomicity", () => {
  it("rolls back the claim and the outbox row when enqueueing fails after the insert", async () => {
    await seedAllOrganizations();
    const failing: EnqueueJob = async (...args) => {
      await realEnqueue(...args);
      throw new Error("boom after insert");
    };

    await tick("2026-11-30T07:00:30.000Z", { enqueue: failing }).catch(
      () => undefined,
    );

    expect(await slotOf(orgs.warsaw.id)).toBe(FRIDAY_WARSAW_SLOT);
    expect(await outboxRows()).toEqual([]);
  });

  it("claims the slot on the next tick after a failed one", async () => {
    await seedAllOrganizations();
    const failing: EnqueueJob = async (...args) => {
      await realEnqueue(...args);
      throw new Error("boom after insert");
    };
    await tick("2026-11-30T07:00:30.000Z", { enqueue: failing }).catch(
      () => undefined,
    );

    await tick("2026-11-30T07:01:30.000Z");

    expect(await slotOf(orgs.warsaw.id)).toBe("2026-11-30T07:00:00.000Z");
    expect(await outboxOf(orgs.warsaw.id)).toHaveLength(1);
  });
});

describe("runOrganizationSchedulesTick for a schedule that never ran", () => {
  it("does not backfill the slot that passed before the first tick", async () => {
    await tick("2026-11-30T07:00:30.000Z");

    expect(await outboxRows()).toEqual([]);
  });

  it("starts at the first slot after the first tick", async () => {
    await tick("2026-11-30T07:00:30.000Z");

    await tick("2026-12-01T07:00:20.000Z");

    const warsawRows = await outboxOf(orgs.warsaw.id);
    expect(warsawRows).toHaveLength(1);
    expect(await slotOf(orgs.warsaw.id)).toBe("2026-12-01T07:00:00.000Z");
  });
});
