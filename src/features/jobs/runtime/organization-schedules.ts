import { CronExpressionParser } from "cron-parser";
import type { EffectiveSchedule, EnqueueJob } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";

const MINUTE_MS = 60_000;
export const SLOT_LOOKBACK_MS = 2 * 60 * MINUTE_MS;

function wallClock(instant: Date, zone: string): string {
  return instant.toLocaleString("sv-SE", { timeZone: zone });
}

export function latestDueSlot(
  cron: string,
  zone: string,
  lastSlotAt: Date | null,
  now: Date,
): Date | null {
  if (lastSlotAt === null) {
    return null;
  }
  const minuteEnd = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS + 1000;
  const slot = CronExpressionParser.parse(cron, {
    currentDate: new Date(minuteEnd),
    tz: zone,
  })
    .prev()
    .toDate();
  const age = now.getTime() - slot.getTime();
  const stale =
    slot.getTime() <= lastSlotAt.getTime() || age > SLOT_LOOKBACK_MS;
  // WHY: a wall-clock minute repeated by the autumn clock change must fire once, not twice.
  const repeatedWallClock =
    wallClock(slot, zone) === wallClock(lastSlotAt, zone);
  return stale || repeatedWallClock ? null : slot;
}

export const ORGANIZATION_BATCH_SIZE = 500;

export interface OrganizationSchedulesTickOptions {
  schedules: readonly EffectiveSchedule[];
  now: Date;
  appTimezone: string;
  enqueue: EnqueueJob;
  batchSize?: number;
}

interface OrganizationRow {
  id: string;
  timezone: string | null;
}

interface SlotRow {
  organizationId: string;
  lastSlotAt: Date;
}

function isOrganizationTimeSchedule(schedule: EffectiveSchedule): boolean {
  return (
    schedule.scope === "organization" && schedule.timezone === "organization"
  );
}

function readBatch(
  scheduleId: string,
  afterId: string | null,
  batchSize: number,
): Promise<{ organizations: OrganizationRow[]; slots: SlotRow[] }> {
  return withoutTenantScope("jobs: organization schedule tick", async () => {
    const organizations = await prisma.organization.findMany({
      where: afterId === null ? {} : { id: { gt: afterId } },
      select: { id: true, timezone: true },
      orderBy: { id: "asc" },
      take: batchSize,
    });
    const slots = await prisma.jobOrganizationSlot.findMany({
      where: {
        scheduleId,
        organizationId: { in: organizations.map(({ id }) => id) },
      },
      select: { organizationId: true, lastSlotAt: true },
    });
    return { organizations, slots };
  });
}

async function recordEnablingMoment(
  organizationId: string,
  scheduleId: string,
  now: Date,
): Promise<void> {
  await prisma.jobOrganizationSlot.createMany({
    data: [{ organizationId, scheduleId, lastSlotAt: now }],
    skipDuplicates: true,
  });
}

async function claimAndEnqueue(
  options: OrganizationSchedulesTickOptions,
  schedule: EffectiveSchedule,
  organizationId: string,
  previousSlotAt: Date,
  slot: Date,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.jobOrganizationSlot.updateMany({
      where: {
        organizationId,
        scheduleId: schedule.id,
        lastSlotAt: previousSlotAt,
      },
      data: { lastSlotAt: slot },
    });
    if (claimed.count === 0) {
      return;
    }
    await options.enqueue(
      { organizationId, actorUserId: null, serviceMode: false },
      schedule.job,
      schedule.settings,
      { jobKey: `${schedule.id}-${slot.toISOString()}`, tx },
    );
  });
}

async function tickOrganization(
  options: OrganizationSchedulesTickOptions,
  schedule: EffectiveSchedule,
  organization: OrganizationRow,
  lastSlotAt: Date | undefined,
): Promise<void> {
  if (lastSlotAt === undefined) {
    await recordEnablingMoment(organization.id, schedule.id, options.now);
    return;
  }
  const slot = latestDueSlot(
    schedule.cron,
    organization.timezone ?? options.appTimezone,
    lastSlotAt,
    options.now,
  );
  if (slot !== null) {
    await claimAndEnqueue(options, schedule, organization.id, lastSlotAt, slot);
  }
}

async function tickSchedule(
  options: OrganizationSchedulesTickOptions,
  schedule: EffectiveSchedule,
  failures: unknown[],
): Promise<void> {
  const batchSize = options.batchSize ?? ORGANIZATION_BATCH_SIZE;
  let afterId: string | null = null;
  let batchLength = batchSize;
  while (batchLength === batchSize) {
    const { organizations, slots }: Awaited<ReturnType<typeof readBatch>> =
      await readBatch(schedule.id, afterId, batchSize);
    const lastSlots = new Map(
      slots.map((row) => [row.organizationId, row.lastSlotAt]),
    );
    for (const organization of organizations) {
      try {
        await tickOrganization(
          options,
          schedule,
          organization,
          lastSlots.get(organization.id),
        );
      } catch (error) {
        failures.push(error);
      }
    }
    batchLength = organizations.length;
    afterId = organizations.at(-1)?.id ?? null;
  }
}

export async function runOrganizationSchedulesTick(
  options: OrganizationSchedulesTickOptions,
): Promise<void> {
  const failures: unknown[] = [];
  for (const schedule of options.schedules.filter(isOrganizationTimeSchedule)) {
    await tickSchedule(options, schedule, failures);
  }
  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      `${failures.length} organization schedule claims failed`,
    );
  }
}
